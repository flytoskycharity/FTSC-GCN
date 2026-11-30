import {canonical} from '../_lib/workspace-registry.js';
import {limited} from '../_lib/auth.js';
import {initializeDatabase} from '../_lib/db.js';
import {html,esc} from '../_lib/util.js';

export async function onRequestGet({env,request,params}) {
  if(!/^[a-f0-9]{32}$/.test(params.token))return html('Mã xác minh không hợp lệ.',400);
  await initializeDatabase(env);
  if(await limited(env,request,'check',120,36e5))return html('Vui lòng thử lại sau ít phút.',429);
  try {
    const r=await canonical(env,params.token);
    const fields=[['Người nhận',r.name],['Mã giấy',r.code],['Hoạt động / mẫu giấy',r.project],['Ngày cấp',r.date],['Ghi nhận',r.amountText]];
    return html(`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Xác thực giấy chứng nhận | Fly To Sky</title><link rel="stylesheet" href="/assets/site.css"><main class="wrap"><article class="card"><p>Certificate · FTS Workspace</p><h1>${esc(r.type)}</h1><p><strong>${r.status==='revoked'?'Đã thu hồi':'Đã phát hành'}</strong></p><dl class="profile">${fields.filter(x=>x[1]).map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><a href="/">Về cổng tra cứu</a></article></main></html>`);
  } catch(e){return html(e.code==='source_missing'?'Không tìm thấy giấy.':'Tạm thời chưa xác nhận được trạng thái giấy. Vui lòng thử lại.',e.code==='source_missing'?404:503);}
}
