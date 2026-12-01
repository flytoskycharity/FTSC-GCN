import {canonical} from '../_lib/workspace-registry.js';
import {limited} from '../_lib/auth.js';
import {pageRoute} from '../_lib/pages.js';
import {renderVerify} from '../_lib/render.js';
import {html} from '../_lib/util.js';

export const onRequestGet=pageRoute(p=>'/xac-minh-workspace/'+p.token,async ({env,request,params,x})=>{
  if(!/^[a-f0-9]{32}$/.test(params.token))return html(renderVerify(x,null,'invalid'),400);
  if(await limited(env,request,'check',120,36e5))return html('Vui lòng thử lại sau ít phút.',429);
  try {
    const row=await canonical(env,params.token);
    return html(renderVerify(x,{code:row.code,sig:params.token},row.status,null,row));
  }catch(e){
    if(e.code==='source_missing')return html(renderVerify(x,null,'invalid'),404);
    return html('Tạm thời chưa xác nhận được giấy. Vui lòng thử lại.',503);
  }
});