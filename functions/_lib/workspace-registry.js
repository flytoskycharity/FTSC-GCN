import {nameKey} from './util.js';
import {loadSettings} from './db.js';

export class WorkspaceSourceError extends Error {
  constructor(code,message){super(message);this.code=code;}
}

export async function canonical(env, token) {
  const settings = await loadSettings(env);
  const source = settings.sources?.workspace;
  if (!source?.url || source.enabled === false) throw new WorkspaceSourceError('source_disabled','Workspace chưa bật liên thông.');
  let origin;
  try { origin=new URL(source.url); } catch { throw new WorkspaceSourceError('source_url','Địa chỉ Workspace không hợp lệ.'); }
  if (origin.protocol !== 'https:') throw new WorkspaceSourceError('source_url','Địa chỉ Workspace không hợp lệ.');
  const apiOrigin=origin.hostname==='workspace.flytoskycharity.vn'?'https://fts-workspace.pages.dev':origin.origin;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  let c;
  try {
    const res=await fetch(new URL('/api/public/certificate?token='+encodeURIComponent(token),apiOrigin),{redirect:'manual',signal:controller.signal});
    if (!res.ok) throw new WorkspaceSourceError(res.status===404?'source_missing':'source_unreachable','Workspace chưa xác nhận giấy.');
    c=await res.json().catch(()=>null);
    if (!c || !['issued','revoked'].includes(c.status) || !c.number || !c.name) throw new WorkspaceSourceError('source_invalid','Hồ sơ không hợp lệ.');
  } catch(e){
    if(e instanceof WorkspaceSourceError)throw e;
    throw new WorkspaceSourceError(controller.signal.aborted?'source_timeout':'source_unreachable','Không nhận được phản hồi xác minh.');
  } finally {clearTimeout(timer);}
  return {source:'workspace',sourceLabel:'FTS Workspace',type:c.kind,code:c.number,name:c.name,project:c.activity||c.title,org:c.org||'',decision:c.decision||'',file:['image/png','image/jpeg','image/webp','application/pdf'].includes(c.mime)?{mime:c.mime,url:'/api/workspace-file?token='+token}:null,
    documentHash:c.documentHash||'',date:c.date,amountText:c.reason,status:c.status==='issued'?'valid':'revoked',url:new URL('/xac-minh/'+token,origin).href,documents:[]};
}

export function indexStatement(env, token, row, replace) {
  const conflict = replace ? 'DO UPDATE SET name_key=excluded.name_key,record=excluded.record' : 'DO NOTHING';
  return env.DB.prepare('INSERT INTO workspace_lookup(token,name_key,record) VALUES(?,?,?) ON CONFLICT(token) '+conflict)
    .bind(token,nameKey(row.name),JSON.stringify(row));
}

export async function searchRegistry(env, q, byName) {
  // Older confirmations stored only a token and certificate number. Index a bounded batch per search.
  const pending = await env.DB.prepare(`SELECT r.token FROM workspace_registry r
    LEFT JOIN workspace_lookup i ON i.token=r.token WHERE i.token IS NULL
    ORDER BY (r.code=? ) DESC, random() LIMIT 7`).bind(q).all();
  const filled = await Promise.allSettled(pending.results.slice(0,6).map(async ({token}) => {
    const row = await canonical(env,token);
    await indexStatement(env,token,row,false).run();
  }));
  const key = byName ? nameKey(q) : '';
  const rows = await env.DB.prepare(`SELECT i.record FROM workspace_lookup i
    JOIN workspace_registry r ON r.token=i.token WHERE r.code=? OR
    (?<>'' AND (i.name_key LIKE ? OR i.name_key LIKE ?))
    ORDER BY r.confirmed_at DESC LIMIT 50`).bind(q,key,key+'%','% '+key+'%').all();
  return {results:rows.results.map(x=>JSON.parse(x.record)),
    incomplete:filled.some(x=>x.status==='rejected') || pending.results.length>6};
}

export async function workspaceFileMatch(env,hash) {
  const source=(await loadSettings(env)).sources?.workspace;
  if (!source?.url || source.enabled===false || !env.FEDERATION_KEY) return null;
  const origin=new URL(source.url);
  if(origin.protocol!=='https:')return null;
  const apiOrigin=origin.hostname==='workspace.flytoskycharity.vn'?'https://fts-workspace.pages.dev':origin.origin;
  const res=await fetch(new URL('/api/public/federation-certificates?sha256='+hash,apiOrigin),{
    headers:{'x-fts-federation-key':env.FEDERATION_KEY},redirect:'manual',signal:AbortSignal.timeout(8000)
  });
  if(!res.ok)throw new Error('Workspace chưa phản hồi.');
  const {results}=await res.json();
  if(results?.length!==1)return null;
  const row=results[0];
  const token=new URL(row.url).pathname.match(/^\/xac-minh\/([a-f0-9]{32})$/)?.[1];
  if(!token)return null;
  return {code:row.code,name:row.name,project:row.project,kind:row.type,revoked:row.status==='revoked',url:'/xac-minh-workspace/'+token};
}
