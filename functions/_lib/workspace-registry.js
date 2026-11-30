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
  return {source:'workspace',sourceLabel:'FTS Workspace',type:c.kind,code:c.number,name:c.name,project:c.title,
    date:c.date,amountText:c.reason,status:c.status==='issued'?'valid':'revoked',url:new URL('/xac-minh/'+token,origin).href,documents:[]};
}
