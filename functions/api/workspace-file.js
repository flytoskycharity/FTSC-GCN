import {initializeDatabase,loadSettings} from '../_lib/db.js';
import {limited} from '../_lib/auth.js';
import {json} from '../_lib/util.js';

export async function onRequestGet({request,env}) {
  const query=new URL(request.url).searchParams,token=query.get('token');
  if(!/^[a-f0-9]{32}$/.test(token||''))return json({error:'Mã giấy không hợp lệ.'},400);
  await initializeDatabase(env);
  if(await limited(env,request,'workspace-file',150,36e5))return json({error:'Vui lòng thử lại sau.'},429);
  const source=(await loadSettings(env)).sources?.workspace;
  if(!source?.url||source.enabled===false||!env.FEDERATION_KEY)return json({error:'Chưa kết nối Workspace.'},503);
  const base=new URL(source.url);
  if(base.protocol!=='https:')return json({error:'Địa chỉ Workspace không hợp lệ.'},503);
  const origin=base.hostname==='workspace.flytoskycharity.vn'?'https://fts-workspace.pages.dev':base.origin;
  try{
    const res=await fetch(new URL('/api/public/certificate?portalFile=1&token='+token,origin),{headers:{'x-fts-federation-key':env.FEDERATION_KEY},redirect:'manual',signal:AbortSignal.timeout(20000)});
    if(res.status===404)return json({error:'Bản gốc chưa sẵn sàng hoặc giấy đã thu hồi.'},404);
    const mime=res.headers.get('content-type'),ext={'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[mime];
    if(!res.ok||!ext)return json({error:'Chưa tải được bản gốc từ Workspace.'},502);
    return new Response(res.body,{headers:{'Content-Type':mime,'Content-Disposition':(query.has('dl')?'attachment':'inline')+'; filename="GCN-'+token+'.'+ext+'"','Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
  }catch{return json({error:'Workspace chưa phản hồi. Vui lòng thử lại.'},502);}
}