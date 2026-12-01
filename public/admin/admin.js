// Trang quản trị Cổng tra cứu Giấy chứng nhận Fly To Sky.
(() => {
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const vnd = n => n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString('vi-VN') + 'đ';
  // Giờ hệ thống tự ghi (CURRENT_TIMESTAMP của D1, dạng "2026-11-06 06:22:10", hoặc có đuôi Z) là giờ quốc tế UTC:
  // đổi sang giờ Việt Nam (UTC+7). Giờ admin tự nhập (dạng "2026-11-06T20:00") đã là giờ Việt Nam, giữ nguyên.
  const dmy = v => {
    let t = String(v || '');
    if (/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?|T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z)$/.test(t)) {
      const d = new Date(t.replace(' ', 'T').replace(/Z?$/, 'Z'));
      if (!isNaN(d)) t = new Date(d.getTime() + 7 * 36e5).toISOString().slice(0, 16);
    }
    const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
    return m ? (m[4] ? `${m[4]}:${m[5]} ` : '') + `${m[3]}/${m[2]}/${m[1]}` : t;
  };
  const app = $('#app');
  // Không ghi sẵn đường dẫn Google Sheets: tệp này công khai, ai có link sheet đang chia sẻ là xem được toàn bộ dữ liệu.
  const SHEET = '';
  let me = null, campaigns = [], tplMeta = null;

  // ---------- tiện ích ----------
  async function api(path, body, method) {
    const opt = { method: method || (body ? 'POST' : 'GET'), headers: {} };
    if (body instanceof FormData) opt.body = body;
    else if (body instanceof Blob) { opt.body = body; opt.headers['Content-Type'] = body.type || 'application/octet-stream'; }
    else if (body) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    const r = await fetch(path, opt);
    let d = {};
    try { d = await r.json(); } catch { d = { error: 'Máy chủ trả dữ liệu không hợp lệ (' + r.status + ')' }; }
    if (r.status === 401) { me = null; boot(); throw new Error(d.error || 'Hết phiên đăng nhập'); }
    if (d.mustChange) { me.mustChange = true; boot(); throw new Error(d.error); }
    if (!r.ok) throw new Error(d.error || 'Lỗi ' + r.status);
    if (opt.method !== 'GET' && !path.startsWith('/api/admin/cert-render')) setTimeout(() => kickQueue(), 300);
    return d;
  }
  let toastTimer;
  function toast(msg, bad) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, bad ? 6000 : 3000);
  }
  const fail = e => toast(e.message || String(e), true);
  const modal = {
    open(html, wide) {
      const m = $('#modal');
      $('.modal-box', m).classList.toggle('wide', !!wide);
      $('.modal-body', m).innerHTML = html; m.hidden = false;
      $('.modal-body input, .modal-body select, .modal-body textarea', m)?.focus();
      return $('.modal-body', m);
    },
    close() { if ($('.modal-body').dataset.sending) return; $('#modal').hidden = true; $('.modal-body', $('#modal')).innerHTML = ''; },
  };
  $('.modal-x').addEventListener('click', modal.close);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) modal.close(); });
  const formData = form => {
    const o = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      o[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    }
    return o;
  };
  const field = (name, label, value = '', o = {}) => {
    const attrs = `name="${name}" ${o.required ? 'required' : ''} ${o.ph ? `placeholder="${esc(o.ph)}"` : ''} ${o.max ? `maxlength="${o.max}"` : ''}`;
    let input;
    if (o.type === 'textarea') input = `<textarea ${attrs} rows="${o.rows || 4}">${esc(value)}</textarea>`;
    else if (o.options) input = `<select ${attrs}>${o.options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    else input = `<input ${attrs} type="${o.type || 'text'}" value="${esc(value)}"${o.list ? ` list="${o.list}"` : ''}>`;
    return `<label class="f"><span>${esc(label)}</span>${input}${o.help ? `<small>${o.help}</small>` : ''}</label>`;
  };
  const check = (name, label, on) => `<label class="chk"><input type="checkbox" name="${name}"${on ? ' checked' : ''}> ${esc(label)}</label>`;
  const upload = (name, label, value, folder) => `<label class="f"><span>${esc(label)}</span><div class="upl"><input name="${name}" value="${esc(value || '')}" placeholder="/media/... hoặc để trống">${value ? `<img src="${esc(value)}" alt="">` : ''}<button type="button" class="btn ghost sm" data-upload="${name}" data-folder="${folder}">Tải ảnh</button></div></label>`;
  // Nút tải ảnh trong biểu mẫu: chọn tệp → đưa lên R2 → điền đường dẫn.
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-upload]');
    if (!b) return;
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = b.dataset.folder === 'confirm' ? 'application/pdf,image/png,image/jpeg' : 'image/png,image/jpeg,image/webp,image/svg+xml';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      const fd = new FormData(); fd.append('file', f); fd.append('folder', b.dataset.folder || 'uploads');
      b.disabled = true; b.textContent = 'Đang tải…';
      try {
        const d = await api('/api/admin/media', fd);
        const target = b.closest('.upl').querySelector('input');
        target.value = d.url; target.dispatchEvent(new Event('change', { bubbles: true }));
        if (!/\.pdf$/.test(d.url) && target.type !== 'hidden') { let img = b.closest('.upl').querySelector('img'); if (!img) { img = document.createElement('img'); b.before(img); } img.src = d.url; }
        toast('Đã tải ảnh lên');
      } catch (x) { fail(x); } finally { b.disabled = false; b.textContent = 'Tải ảnh'; }
    };
    inp.click();
  });
  const loadCampaigns = async () => { campaigns = (await api('/api/admin/campaigns')).campaigns; return campaigns; };
  const campOptions = (all = true) => [...(all ? [['', 'Tất cả dự án']] : []), ['0', '— Không gắn dự án —'], ...campaigns.map(c => [c.id, c.title])];
  const isSuper = () => me?.role === 'super';
  const canEdit = () => me?.role === 'super' || me?.role === 'staff';

  // ---------- đăng nhập ----------
  async function boot() {
    try {
      const d = await fetch('/api/auth').then(r => r.json());
      if (!d.configured) { app.innerHTML = `<div class="login"><form><img src="/brand/fts-logo-pair.png" alt=""><h1>Chưa cấu hình</h1><p class="sub">Cần gắn D1 (DB), đặt ADMIN_PASSWORD và ADMIN_SESSION_SECRET trên Cloudflare Pages, rồi triển khai lại.</p></form></div>`; return; }
      me = d.loggedIn ? d.user : null;
    } catch { me = null; }
    if (!me) return loginView();
    if (me.mustChange) return changeView(true);
    shell();
  }
  function loginView() {
    app.innerHTML = `<div class="login"><form id="lf"><img src="/brand/fts-logo-pair.png" alt="Fly To Sky"><h1>Quản trị Cổng tra cứu GCN</h1><p class="sub">Hệ thống từ thiện Fly To Sky</p>${field('username', 'Tên đăng nhập', '', { required: true })}${field('password', 'Mật khẩu', '', { type: 'password', required: true })}<button class="btn" style="width:100%;justify-content:center">Đăng nhập</button><p class="err" hidden></p></form></div>`;
    { const lf = document.getElementById('lf'); lf.elements.username?.setAttribute('autocomplete', 'username'); lf.elements.password?.setAttribute('autocomplete', 'current-password'); }
    $('#lf').addEventListener('submit', async e => {
      e.preventDefault();
      const err = $('#lf .err'); err.hidden = true;
      try { const d = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(formData(e.target)) }).then(async r => ({ ok: r.ok, ...(await r.json()) })); if (!d.ok) throw new Error(d.error); boot(); }
      catch (x) { err.textContent = x.message; err.hidden = false; }
    });
  }
  function changeView(forced) {
    const html = `<form id="cf">${forced ? '<p class="hint">Đây là lần đăng nhập đầu tiên hoặc mật khẩu vừa được đặt lại. Vui lòng đổi mật khẩu để tiếp tục.</p>' : ''}${field('current', 'Mật khẩu hiện tại', '', { type: 'password', required: true })}${field('next', 'Mật khẩu mới (ít nhất 8 ký tự)', '', { type: 'password', required: true })}${field('again', 'Nhập lại mật khẩu mới', '', { type: 'password', required: true })}<button class="btn">Đổi mật khẩu</button><p class="err" hidden></p></form>`;
    const host = forced ? (app.innerHTML = `<div class="login"><div class="modal-box" style="width:min(440px,100%)"><h2>Đổi mật khẩu</h2>${html}</div></div>`, app) : modal.open('<h2>Đổi mật khẩu</h2>' + html);
    $('#cf', host).addEventListener('submit', async e => {
      e.preventDefault();
      const v = formData(e.target), err = $('#cf .err', host);
      if (v.next !== v.again) { err.textContent = 'Hai lần nhập mật khẩu mới chưa khớp.'; err.hidden = false; return; }
      try { await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'change', current: v.current, next: v.next }) }).then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); }); toast('Đã đổi mật khẩu'); if (!forced) modal.close(); boot(); }
      catch (x) { err.textContent = x.message; err.hidden = false; }
    });
  }

  // ---------- khung ----------
  const TABS = [
    ['tong-quan', 'Tổng quan', overview], ['du-an', 'Dự án kêu gọi', campaignsView], ['mau', 'Mẫu Giấy chứng nhận', templatesView],
    ['duyet', 'Duyệt ủng hộ', approveView], ['de-xuat', 'Đề xuất điều chỉnh', fixView], ['giay', 'Giấy chứng nhận', certsView], ['nhat-ky', 'Nhật ký xác thực', logsView], ['giao-dich', 'Sao kê (không bắt buộc)', txView], ['nhap', 'Nhập dữ liệu cũ', importView],
    ['cai-dat', 'Cài đặt', settingsView, true], ['tai-khoan', 'Tài khoản & nhật ký', usersView, true],
  ];
  function shell() {
    app.innerHTML = `<div class="shell"><aside class="side"><a class="side-brand" href="/" target="_blank"><img src="/brand/fts-logo-pair.png" alt=""><b>Cổng tra cứu Giấy chứng nhận</b></a><nav>${TABS.filter(t => !t[3] || isSuper()).map(t => `<a href="#${t[0]}" data-tab="${t[0]}">${esc(t[1])}</a>`).join('')}</nav><div class="side-foot"><p id="qState" class="qstate" hidden></p><p><b>${esc(me.name || me.username)}</b><br>${esc({ super: 'Quản trị cao nhất', staff: 'Cán bộ cấp GCN & dự án', viewer: 'Chỉ xem' }[me.role] || me.role)}</p><div id="ftsp" style="margin:0 0 10px"></div><button type="button" id="chg">Đổi mật khẩu</button><button type="button" id="out">Đăng xuất</button></div></aside><main class="main" id="main"></main></div>`;
    if (window.FTSPush && $('#ftsp')) FTSPush.mount($('#ftsp'), { key: '/api/admin/push/key', subscribe: '/api/admin/push/subscribe', unsubscribe: '/api/admin/push/unsubscribe', test: '/api/admin/push/test', sw: '/push-sw.js' });
    if (window.FTSMobileShell) FTSMobileShell.mount({ icon: '/brand/app/app-icon-128.png', app: 'Giấy chứng nhận', home: '#tong-quan', user: me.name || me.username || '', items: [{ href: '#tong-quan', label: 'Tổng quan', icon: 'home' }, { href: '#duyet', label: 'Duyệt', icon: 'heart' }, { href: '#giay', label: 'Giấy CN', icon: 'award' }, { href: '#du-an', label: 'Dự án', icon: 'folder' }] });
    $('#chg').onclick = () => changeView(false);
    $('#out').onclick = async () => { await fetch('/api/logout', { method: 'POST' }); me = null; window.FTSMobileShell?.unmount(); boot(); };
    // Trên điện thoại bảng hiển thị thành thẻ: gắn tên cột vào từng ô.
    const label = root => root.querySelectorAll('table').forEach(t => {
      const heads = [...t.querySelectorAll('thead th')].map(th => th.textContent.trim());
      if (!heads.length) return;
      t.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => { if (!td.hasAttribute('data-label') && !td.hasAttribute('colspan')) td.setAttribute('data-label', heads[i] || ''); }));
    });
    new MutationObserver(() => label(document)).observe(document.body, { childList: true, subtree: true });
    window.onhashchange = route;
    route();
    kickQueue();
    clearInterval(window.__q); window.__q = setInterval(kickQueue, 60000);
  }
  async function route() {
    const [tab, arg] = (location.hash.slice(1) || 'tong-quan').split('/');
    const t = TABS.find(x => x[0] === tab && (!x[3] || isSuper())) || TABS[0];
    $$('.side nav a').forEach(a => a.classList.toggle('on', a.dataset.tab === t[0]));
    document.body.classList.remove('nav-open');
    try { modal.close(); } catch { /* chưa có khung nào */ }
    const main = $('#main');
    main.innerHTML = '<p class="empty">Đang tải…</p>';
    try { await t[2](main, arg ? decodeURIComponent(arg) : ''); } catch (e) { main.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; }
  }
  const top = (title, sub, actions = '') => `<div class="top"><div><button class="burger" type="button" onclick="document.body.classList.toggle('nav-open')">☰ Menu</button><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="row">${actions}</div></div>`;

  // ---------- Tổng quan ----------
  async function overview(main) {
    const d = await api('/api/admin/stats');
    const sync = d.sync?.at ? `${d.sync.ok ? 'Thành công' : 'Lỗi: ' + esc(d.sync.error)} lúc ${new Date(d.sync.at).toLocaleString('vi-VN')}` : 'Chưa chạy';
    main.innerHTML = top('Tổng quan', 'Cổng tra cứu Giấy chứng nhận của Hệ thống từ thiện Fly To Sky', canEdit() ? '<a class="btn accent" href="#giay/new">+ Cấp giấy</a><a class="btn ghost" href="#du-an/new">+ Dự án</a>' : '') +
      `<div class="stats"><div class="stat"><b>${d.certs}</b><span>Giấy chứng nhận</span></div><div class="stat"><b>${d.month}</b><span>Cấp trong 30 ngày</span></div><div class="stat"><b>${d.open}/${d.campaigns}</b><span>Dự án đang mở / tổng</span></div><div class="stat${d.unmatched ? ' warn' : ''}"><b>${d.unmatched}</b><span>Giao dịch chưa nhận diện</span></div><div class="stat"><b>${d.pending}</b><span>Đăng ký ủng hộ chờ tiền</span></div><div class="stat"><b>${d.revoked}</b><span>Giấy đã thu hồi</span></div><a class="stat${d.suspicious ? ' warn' : ''}" href="#nhat-ky" style="text-decoration:none;color:inherit"><b>${d.suspicious}</b><span>Xác thực sai/lỗi chờ xử lý</span></a></div>
      ${d.sharedCount ? `<div class="card" style="border:1px solid #f0b429;background:#fffbea"><h2>⚠ ${d.sharedCount} tệp bản gốc đang gắn cho nhiều giấy khác nhau</h2><p class="hint">Thường do dán nhầm “Link bản gốc” khi nhập liệu. Trang Kiểm tra giấy sẽ không so ảnh các giấy này cho tới khi sửa. Bấm từng mã → Sửa → dán đúng link bản gốc của giấy đó (giấy nào đã đúng thì giữ nguyên).</p><div class="tbl"><table><tbody>${d.sharedFiles.map(g => `<tr><td>${g.map(c => `<a href="#giay/q${encodeURIComponent(c.code)}"><code>${esc(c.code)}</code></a> <span class="sub">${esc(c.name)} · ${esc(c.campaign || '')}</span>`).join('<br>')}</td></tr>`).join('')}</tbody></table></div></div>` : ''}<div class="grid2"><div class="card"><h2>Giấy cấp gần đây</h2><div class="tbl"><table><tbody>${d.recent.map(c => `<tr><td><b>${esc(c.name)}</b><span class="sub">${esc(c.campaign_name)}</span></td><td><a href="/xac-thuc/${c.code.split('/').map(encodeURIComponent).join('/')}?s=${c.sig}" target="_blank"><code>${esc(c.code)}</code></a><span class="sub">${dmy(c.issued_date)}</span></td><td>${c.amount ? vnd(c.amount) : esc(c.amount_text)}</td></tr>`).join('') || '<tr><td class="empty">Chưa có giấy nào</td></tr>'}</tbody></table></div></div>
      <div class="card"><h2>Duyệt ủng hộ</h2><p>${d.pending ? `Có <b>${d.pending}</b> lượt ủng hộ đang chờ duyệt.` : 'Không có lượt nào chờ duyệt.'} <a href="#duyet">Mở →</a></p><p>${d.fixes ? `Có <b>${d.fixes}</b> đề xuất điều chỉnh thông tin giấy.` : 'Không có đề xuất điều chỉnh nào.'} <a href="#de-xuat">Mở →</a></p><h3 style="margin-top:18px">Hoạt động gần đây</h3><div class="tbl"><table><tbody>${d.audit.map(a => `<tr><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td class="sub">${dmy(a.at)}</td></tr>`).join('')}</tbody></table></div></div></div>`;
  }

  // ---------- Dự án ----------
  const STATUS = { draft: ['Nháp', 'mute'], open: ['Đang mở', 'ok'], closed: ['Đã kết thúc', 'warn'], hidden: ['Ẩn', 'bad'] };
  let campState = { q: '', st: '' };
  async function campaignsView(main, arg) {
    await loadCampaigns();
    main.innerHTML = top('Dự án kêu gọi', 'Dự án hiển thị trên cổng, cú pháp chuyển khoản và cách cấp Giấy chứng nhận tự động.', canEdit() ? '<button class="btn accent" id="newC">+ Thêm dự án</button><button class="btn ghost" id="syncK">Đồng bộ dự án Tủ sách Bồ Câu Trắng</button>' : '') +
      `<div class="filters"><input type="search" id="cq" placeholder="Tìm dự án theo tên, cú pháp…" value="${esc(campState.q)}"><select id="cs"><option value="">Mọi trạng thái</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${campState.st === k ? ' selected' : ''}>${v[0]} (${campaigns.filter(c => c.status === k).length})</option>`).join('')}</select></div><div class="card tbl"><table><thead><tr><th>Dự án</th><th>Trạng thái</th><th>Cú pháp</th><th>Đã nhận / mục tiêu</th><th>GCN</th><th>Mẫu</th><th></th></tr></thead><tbody id="cbody"></tbody></table></div>`;
    // Đang mở lên đầu, rồi nháp, đã kết thúc, ẩn; cùng nhóm thì theo thứ tự ưu tiên rồi mới nhất.
    const RANK = { open: 0, draft: 1, closed: 2, hidden: 3 };
    const sorted = [...campaigns].sort((a, b) => (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9) || (b.sort || 0) - (a.sort || 0) || b.id - a.id);
    const row = c => `<tr><td><b>${esc(c.title)}</b>${c.external_url ? ' <span class="tag">Liên kết Tủ sách Bồ Câu Trắng</span>' : ''}<span class="sub">${c.kind === 'program' ? 'Chương trình (không quy ra tiền)' : 'Quyên góp tiền'} · ${dmy(c.start_at) || '…'} → ${dmy(c.end_at) || '…'}</span></td><td><span class="tag ${STATUS[c.status]?.[1]}">${STATUS[c.status]?.[0] || c.status}</span></td><td>${c.memo_prefix || c.external_memo ? `<code>${esc(c.memo_prefix || c.external_memo)} SĐT</code>` : '—'}</td><td>${vnd(c.raised)}${c.goal ? ' / ' + vnd(c.goal) : ''}</td><td><a href="#giay/c${c.id}">${c.certs}</a></td><td><a href="#mau/${c.id}">${c.templates || 'Chung'}</a></td><td class="acts">${canEdit() ? `<button class="btn sm ghost" data-edit="${c.id}">Sửa</button> <a class="btn sm ghost" href="#giay/new${c.id}">Cấp GCN</a> ` : ''}<a class="btn sm link" href="/du-an/${esc(c.slug)}" target="_blank">Xem</a></td></tr>`;
    const drawC = () => {
      const k = campState.q.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
      const list = sorted.filter(c => (!campState.st || c.status === campState.st) && (!k || (c.title + ' ' + (c.memo_prefix || c.external_memo || '')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').includes(k)));
      $('#cbody').innerHTML = list.map(row).join('') || '<tr><td colspan="7" class="empty">Không có dự án phù hợp. Bấm “Thêm dự án” hoặc nhập từ bảng KEUGOI ở mục Nhập dữ liệu cũ.</td></tr>';
      $$('[data-edit]', main).forEach(b => b.onclick = () => editCampaign(campaigns.find(c => c.id == b.dataset.edit)));
    };
    $('#cq').addEventListener('input', e => { campState.q = e.target.value; drawC(); });
    $('#cs').addEventListener('change', e => { campState.st = e.target.value; drawC(); });
    drawC();
    $('#newC')?.addEventListener('click', () => editCampaign({}));
    $('#syncK')?.addEventListener('click', async e => { e.target.disabled = true; try { const r = await api('/api/admin/campaigns', { action: 'syncKhuyendoc' }); toast(`Đã đồng bộ: thêm ${r.added}, cập nhật ${r.updated} dự án · ${r.templates == null ? 'Tủ sách chưa chia sẻ phôi' : r.templates + ' phôi Tủ sách'}`); route(); } catch (x) { fail(x); e.target.disabled = false; } });
    if (arg === 'new' && canEdit()) editCampaign({});
  }
  function editCampaign(c) {
    const m = modal.open(`<h2>${c.id ? 'Sửa dự án' : 'Thêm dự án'}</h2>${c.external_url ? '<p class="hint"><b>Dự án liên kết từ Tủ sách Bồ Câu Trắng.</b> Thông tin, tiến độ và quyền lợi tự cập nhật từ Khuyendoc mỗi 30 phút (sửa ở admin Khuyendoc). Ủng hộ và cấp GCN diễn ra ở Khuyendoc với cú pháp TUSACH. Có thể cấp giấy thủ công, cấu hình nhận hiện vật và duyệt hiện vật tại cổng này.</p>' : ''}<form id="cform">${field('title', 'Tên dự án *', c.title, { required: true, max: 200 })}<div class="fg">${field('status', 'Trạng thái', c.status || 'open', { options: Object.entries(STATUS).map(([k, v]) => [k, v[0]]) })}${field('kind', 'Loại', c.kind || 'money', { options: [['money', 'Quyên góp tiền'], ['program', 'Chương trình, hoạt động (không quy ra tiền)']] })}</div><div class="fg">${field('start_at', 'Bắt đầu', (c.start_at || '').slice(0, 16), { type: 'datetime-local' })}${field('end_at', 'Kết thúc', (c.end_at || '').slice(0, 16), { type: 'datetime-local' })}</div><div class="fg">${field('memo_prefix', 'Cú pháp chuyển khoản', c.memo_prefix, { ph: 'VD: TRONGRUNG', max: 40, help: 'Người ủng hộ ghi: <code>CÚ PHÁP SĐT</code>. Mỗi dự án một cú pháp riêng, khác với cú pháp TUSACH của Khuyendoc.' })}${field('cert_prefix', 'Tiền tố mã giấy', c.cert_prefix, { ph: 'Mặc định FTS', max: 10, help: 'Mã giấy dạng TIỀNTỐ-NĂM-7 số ngẫu nhiên.' })}</div><div class="fg">${field('goal', 'Số tiền kêu gọi (VNĐ)', c.goal || '', { ph: '0 = không đặt mục tiêu' })}${field('raised_offset', 'Số tiền đã nhận ngoài sao kê (VNĐ)', c.raised_offset || '', { help: 'Cộng thêm vào số đã nhận (tiền mặt, tài khoản khác…).' })}</div>${check('accept_donations', 'Nhận ủng hộ trực tuyến (hiện form + mã QR trên trang dự án)', c.accept_donations !== 0)}<div class="sect"><b>Quy đổi đóng góp (không bắt buộc)</b><p class="sub">VD: Trồng rừng 50.000đ = 1 cây; Tủ sách 30.000đ = 1 cuốn sách. Người ủng hộ chọn số lượng, Giấy chứng nhận ghi kèm số quy đổi.</p><div class="fg">${field('unit_price', 'Số tiền cho 1 đơn vị (VNĐ)', c.unit_price || '', { ph: 'VD: 50000' })}${field('unit_name', 'Tên đơn vị', c.unit_name || '', { ph: 'VD: cây, cuốn sách, suất quà', max: 30 })}</div>${check('unit_strict', 'Chỉ nhận theo bội số của đơn giá (VD: 50.000đ, 100.000đ…)', !!c.unit_strict)}<p class="sub">Có 2 mẫu giấy cho dự án: số tiền <b>chia hết</b> đơn giá → mẫu quy đổi (mẫu có ô “Số lượng quy đổi”, VD in 10 cây); số tiền <b>lẻ</b> → mẫu ghi bằng tiền.</p>${c.id && c.unit_price ? `<button type="button" class="btn ghost sm" id="retpl">Chọn lại mẫu cho các giấy đã cấp theo quy tắc này</button>` : ''}</div><div class="sect"><b>Quyên góp hiện vật (không bắt buộc)</b><p class="sub">VD: Tủ sách nhận thêm sách; Màn hình chia sẻ nhận máy tính, màn hình. Người gửi tự trả phí vận chuyển, gửi về văn phòng Hà Nội hoặc Gia Lai (sửa ở Cài đặt). Khi nhận hàng, bạn kiểm đếm ở mục Duyệt ủng hộ → hệ thống cấp Giấy xác nhận ủng hộ hiện vật.</p>${check('items_accept', 'Nhận quyên góp hiện vật (hiện nút “Quyên góp hiện vật” trên trang dự án)', !!c.items_accept)}${field('item_types', 'Danh mục hiện vật (mỗi dòng: Tên | đơn vị | mục tiêu)', c.item_types, { type: 'textarea', rows: 3, help: 'VD: <code>Sách thiếu nhi | cuốn | 5000</code>, <code>Máy tính để bàn | bộ | 20</code>. Mục tiêu không bắt buộc. Để trống thì người gửi tự ghi tên hiện vật.' })}${field('item_note', 'Yêu cầu về hiện vật', c.item_note, { type: 'textarea', rows: 2, max: 2000, help: 'VD: Sách còn mới trên 70%, không rách, không viết bậy; máy tính khởi động được, kèm dây nguồn.' })}</div>${field('summary', 'Tóm tắt (1–2 câu)', c.summary, { type: 'textarea', rows: 2, max: 400 })}${c.slug === 'quy-chung' ? '<p class="hint">Đây là <b>Quỹ chung các dự án</b>: nhận ủng hộ không chỉ định dự án, hiện đầu tiên ở trang Quyên góp. Không xóa được.</p>' : ''}${field('benefits', 'Quyền lợi riêng của dự án (mỗi dòng: mức tối thiểu | nội dung)', c.benefits, { type: 'textarea', rows: 3, help: 'VD: <code>2000000 | Tên được khắc trên bảng ghi nhận tại công trình</code>. Quyền lợi chung (GCN điện tử, Giấy xác nhận tài trợ…) đặt ở Cài đặt.' })}${field('description', 'Mô tả chi tiết', c.description, { type: 'textarea', rows: 7, help: 'Dòng trống để tách đoạn; dòng bắt đầu bằng "- " là gạch đầu dòng; "## " là tiêu đề nhỏ; **chữ** là in đậm.' })}${upload('cover', 'Ảnh bìa', c.cover, 'covers')}<div class="fg">${field('slug', 'Đường dẫn (tự tạo nếu để trống)', c.slug, { ph: 'trong-rung-2026' })}${field('sort', 'Thứ tự ưu tiên (lớn hiện trước)', c.sort || 0, { type: 'number' })}</div><p class="err" hidden></p><div class="modal-acts">${c.id ? '<button type="button" class="btn danger" id="delC">Xóa</button>' : ''}<button type="button" class="btn ghost" onclick="this.closest('.modal').hidden=true">Hủy</button><button class="btn">Lưu</button></div></form>`);
    $('#cform', m).addEventListener('submit', async e => {
      e.preventDefault();
      try { await api('/api/admin/campaigns', { action: 'save', record: { ...formData(e.target), id: c.id } }); modal.close(); toast('Đã lưu dự án'); route(); }
      catch (x) { const er = $('.err', m); er.textContent = x.message; er.hidden = false; }
    });
    $('#retpl', m)?.addEventListener('click', async () => {
      if (!confirm('Chọn lại mẫu cho các giấy đã cấp của dự án "' + c.title + '": số tiền chia hết → mẫu quy đổi, số lẻ → mẫu ghi tiền. Ảnh giấy sẽ được ghép lại. Tiếp tục?')) return;
      try { const r = await api('/api/admin/campaigns', { action: 'retemplate', id: c.id }); toast(`Đã chọn lại mẫu cho ${r.changed}/${r.total} giấy` + (r.missing ? ` · ${r.missing} giấy chưa có mẫu đúng loại` : '')); } catch (x) { fail(x); }
    });
    $('#delC', m)?.addEventListener('click', async () => {
      if (!confirm('Xóa dự án "' + c.title + '"?')) return;
      try { await api('/api/admin/campaigns', { action: 'delete', id: c.id }); modal.close(); toast('Đã xóa'); route(); } catch (x) { fail(x); }
    });
  }

  // ---------- Mẫu Giấy chứng nhận ----------
  const SAMPLE = { name: 'NGUYỄN VĂN AN', org: 'Giám đốc Công ty ABC', amount: '1.000.000 VNĐ', units: '20', project: 'Tên dự án mẫu', phone: '093****446', code: 'FTS-2026-1234567', date: '06/11/2026', signer: 'Lê Văn Phúc' };
  let settingsCache = null;
  const getSettings = async () => settingsCache || (settingsCache = (await api('/api/admin/settings')).settings);
  const sampleQr = () => 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><rect width="21" height="21" fill="#fff"/><path d="M1 1h7v7H1zM13 1h7v7h-7zM1 13h7v7H1zM10 10h2v2h-2zM14 14h2v2h-2zM17 17h3v3h-3zM10 2h2v5h-2zM2 10h5v2H2z" fill="#000"/><path d="M3 3h3v3H3zM15 3h3v3h-3zM3 15h3v3H3z" fill="#fff"/></svg>');
  async function drawTpl(canvas, t, values) {
    const s = await getSettings();
    return window.FTSCert.draw(canvas, { tpl: t, values: { ...SAMPLE, ...(values || {}) }, images: { qr: sampleQr(), signature: t.sync_revision ? t.signature : s.cert.signature, stamp: t.sync_revision ? t.stamp : s.cert.stamp }, fonts: [s.theme.fontHeading, s.theme.fontBody] });
  }
  async function templatesView(main, arg) {
    await loadCampaigns();
    tplMeta = await api('/api/admin/templates');
    const filter = arg === '' ? 'all' : arg;
    const list = tplMeta.templates.filter(t => (!t.sync_revision || t.enabled) && (filter === 'all' || String(t.campaign_id) === filter || (t.sync_revision && campaigns.find(c=>c.id==filter)?.ext_ref?.startsWith('khuyendoc:'))));
    const cname = id => id === -1 ? 'Tủ sách Bồ Câu Trắng' : id ? (campaigns.find(c => c.id == id)?.title || 'Dự án #' + id) : 'Mẫu chung (mọi dự án)';
    main.innerHTML = top('Mẫu Giấy chứng nhận', 'Mỗi dự án có thể có nhiều mẫu. Khi cấp tự động: chọn mẫu có “mức tiền tối thiểu” cao nhất mà số tiền đạt tới; nhiều mẫu cùng mức thì chọn ngẫu nhiên. Dự án chưa có mẫu riêng dùng mẫu chung, cuối cùng là mẫu mặc định.', canEdit() ? '<button class="btn accent" id="newT">+ Thêm mẫu</button>' : '') +
      `<div class="filters"><select id="tf"><option value="all">Tất cả mẫu</option><option value="0"${filter === '0' ? ' selected' : ''}>Mẫu chung</option>${campaigns.map(c => `<option value="${c.id}"${filter == c.id ? ' selected' : ''}>${esc(c.title)}</option>`).join('')}</select></div><div class="tpl-list">${list.map(t => `<div class="tpl"><canvas data-t="${t.id}"></canvas><div><h3>${esc(t.name)} ${t.enabled ? '' : '<span class="tag mute">Đang tắt</span>'}</h3><p class="sub">${esc(cname(t.campaign_id))}${t.min_amount ? ' · từ ' + vnd(t.min_amount) : ''}</p>${canEdit() && !t.sync_revision ? `<div class="row"><button class="btn sm" data-ed="${t.id}">Sửa</button><button class="btn sm ghost" data-dup="${t.id}">Nhân bản</button></div>` : ''}</div></div>`).join('') || '<div class="card empty">Chưa có mẫu nào ở mục này. Giấy sẽ dùng mẫu mặc định của hệ thống.</div>'}</div>`;
    $('#tf').onchange = e => location.hash = 'mau/' + (e.target.value === 'all' ? '' : e.target.value);
    for (const cv of $$('canvas[data-t]', main)) drawTpl(cv, tplMeta.templates.find(t => t.id == cv.dataset.t), { project: cname(tplMeta.templates.find(t => t.id == cv.dataset.t).campaign_id) });
    $('#newT')?.addEventListener('click', () => editTemplate({ ...JSON.parse(JSON.stringify(tplMeta.defaults)), id: 0, name: 'Mẫu mới', campaign_id: filter === 'all' ? 0 : Number(filter) }));
    $$('[data-ed]', main).forEach(b => b.onclick = () => editTemplate(JSON.parse(JSON.stringify(tplMeta.templates.find(t => t.id == b.dataset.ed)))));
    $$('[data-dup]', main).forEach(b => b.onclick = () => { const t = JSON.parse(JSON.stringify(tplMeta.templates.find(x => x.id == b.dataset.dup))); editTemplate({ ...t, id: 0, name: t.name + ' (bản sao)' }); });
  }
  function editTemplate(t) {
    const keys = tplMeta.fieldKeys, imgKeys = tplMeta.imageKeys;
    let sel = 0;
    const m = modal.open(`<h2>${t.id ? 'Sửa mẫu' : 'Thêm mẫu'}: ${esc(t.name)}</h2><div class="ed"><div><div class="stage" id="stage"><canvas id="tc"></canvas></div><p class="sub" style="margin-top:8px">Kéo các ô trên giấy để đặt vị trí. Chữ căn giữa lấy điểm giữa; ảnh (QR, chữ ký, con dấu) lấy góc trên bên trái.</p></div><form id="tform">${field('name', 'Tên mẫu', t.name, { max: 120 })}${field('campaign_id', 'Dùng cho', t.campaign_id, { options: [['0', 'Mẫu chung (mọi dự án)'], ...campaigns.map(c => [c.id, c.title])] })}<div class="fg">${field('min_amount', 'Mức tiền tối thiểu (VNĐ)', t.min_amount || '', { ph: '0 = mọi mức' })}</div>${field('gift_kind', 'Dùng cho', t.gift_kind || '', { options: [['', 'Mọi lượt ủng hộ'], ['money', 'Chỉ ủng hộ tiền'], ['items', 'Chỉ ủng hộ hiện vật (Giấy xác nhận ủng hộ hiện vật)']] })}${field('amount_rule', 'Dự án có quy đổi (VD 50.000đ = 1 cây): dùng mẫu này khi', t.amount_rule || '', { options: [['', 'Tự động: mẫu có ô “Số lượng quy đổi” → số tiền chia hết; không có → số tiền lẻ'], ['units', 'Số tiền chia hết đơn giá → in quy đổi (VD: 10 cây)'], ['money', 'Số tiền lẻ, không chia hết → in bằng tiền']] })}${check('enabled', 'Đang dùng', t.enabled !== 0)}${upload('background', 'Ảnh nền giấy (PNG/JPG, nên ≥ 2000px)', t.background, 'templates')}<div class="sect"><b>Các ô thông tin</b><div class="fields" id="flist"></div><div class="row"><select id="addKey">${Object.entries(keys).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select><button type="button" class="btn sm ghost" id="addF">+ Thêm ô</button></div></div><div class="sect" id="fprops"></div><p class="err" hidden></p><div class="modal-acts">${t.id ? '<button type="button" class="btn danger" id="delT">Xóa</button>' : ''}<button class="btn">Lưu mẫu</button></div></form></div>`, true);
    const canvas = $('#tc', m), stage = $('#stage', m), form = $('#tform', m);
    let redrawT;
    const redraw = () => { clearTimeout(redrawT); redrawT = setTimeout(async () => { await drawTpl(canvas, t, { project: campaigns.find(c => c.id == form.elements.campaign_id.value)?.title || 'Tên dự án mẫu' }); handles(); }, 60); };
    function handles() {
      $$('.hd', stage).forEach(h => h.remove());
      t.fields.forEach((f, i) => {
        if (f.visible === false) return;
        const h = document.createElement('div');
        const img = imgKeys.includes(f.key);
        h.className = 'hd' + (img ? '' : ' pt') + (i === sel ? ' on' : '');
        h.style.left = f.x + '%'; h.style.top = f.y + '%';
        if (img) { h.style.width = f.w + '%'; h.style.height = (f.w * (t.width / t.height) * (f.key === 'qr' ? 1 : 0.5)) + '%'; h.textContent = keys[f.key]; }
        else { h.style.transform = 'translate(-50%,-50%)'; h.innerHTML = `<span>${esc(keys[f.key])}</span>`; }
        h.addEventListener('pointerdown', e => {
          e.preventDefault(); sel = i; list(); props();
          $$('.hd', stage).forEach(x => x.classList.remove('on')); h.classList.add('on');
          const r = stage.getBoundingClientRect(), sx = e.clientX, sy = e.clientY, ox = f.x, oy = f.y;
          const move = ev => { f.x = Math.round((ox + (ev.clientX - sx) / r.width * 100) * 10) / 10; f.y = Math.round((oy + (ev.clientY - sy) / r.height * 100) * 10) / 10; h.style.left = f.x + '%'; h.style.top = f.y + '%'; };
          const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); props(); redraw(); };
          addEventListener('pointermove', move); addEventListener('pointerup', up);
        });
        stage.appendChild(h);
      });
    }
    function list() {
      $('#flist', m).innerHTML = t.fields.map((f, i) => `<button type="button" data-i="${i}" class="${i === sel ? 'on' : ''}${f.visible === false ? ' off' : ''}"><span>${esc(keys[f.key])}${f.key === 'text' && f.text ? ': ' + esc(f.text.slice(0, 18)) : ''}</span><span>${f.x}, ${f.y}</span></button>`).join('');
      $$('#flist button', m).forEach(b => b.onclick = () => { sel = Number(b.dataset.i); list(); props(); handles(); });
    }
    function props() {
      const f = t.fields[sel], box = $('#fprops', m);
      if (!f) { box.innerHTML = ''; return; }
      const img = imgKeys.includes(f.key);
      box.innerHTML = `<b>${esc(keys[f.key])}</b><div class="fg" style="margin-top:8px">${field('x', 'Ngang (%)', f.x, { type: 'number' })}${field('y', 'Dọc (%)', f.y, { type: 'number' })}</div>${img ? field('w', 'Rộng (% chiều ngang giấy)', f.w, { type: 'number' }) : `${f.key === 'text' ? field('text', 'Nội dung chữ', f.text || '') : field('prefix', 'Chữ đứng trước (tùy chọn)', f.prefix || '', { ph: 'VD: Mã GCN: ' })}<div class="fg">${field('size', 'Cỡ chữ (% ngang)', f.size, { type: 'number' })}${field('color', 'Màu', f.color || '#0e1b3d', { type: 'color' })}</div><div class="fg">${field('align', 'Căn', f.align || 'center', { options: [['left', 'Trái'], ['center', 'Giữa'], ['right', 'Phải']] })}${field('font', 'Kiểu chữ', f.font || '', { options: [['', 'Không chân'], ['serif', 'Có chân']] })}</div>${field('maxw', 'Rộng tối đa (%), chữ dài tự thu nhỏ', f.maxw || '', { type: 'number', ph: 'Tự động' })}${check('bold', 'In đậm', f.bold)}${check('upper', 'Viết hoa toàn bộ', f.upper)}`}${check('visible', 'Hiển thị', f.visible !== false)}<button type="button" class="btn sm danger" id="rmF">Xóa ô này</button>`;
      $$('input,select', box).forEach(el => el.addEventListener('input', () => {
        const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
        if (el.name === 'visible') { if (v) delete f.visible; else f.visible = false; }
        else f[el.name] = v;
        list(); redraw();
      }));
      $('#rmF', box).onclick = () => { t.fields.splice(sel, 1); sel = 0; list(); props(); redraw(); };
    }
    $('#addF', m).onclick = () => {
      const k = $('#addKey', m).value;
      t.fields.push(imgKeys.includes(k) ? { key: k, x: 45, y: 45, w: 10 } : { key: k, x: 50, y: 50, size: 2, color: '#0e1b3d', align: 'center', bold: true, ...(k === 'text' ? { text: 'Nội dung' } : {}) });
      sel = t.fields.length - 1; list(); props(); redraw();
    };
    form.elements.background.addEventListener('change', () => {
      const im = new Image();
      im.onload = () => { t.width = im.naturalWidth || 1600; t.height = im.naturalHeight || 1131; redraw(); };
      t.background = form.elements.background.value; im.src = t.background;
    });
    form.elements.campaign_id.addEventListener('change', redraw);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const v = formData(form);
      try { await api('/api/admin/templates', { action: 'save', record: { id: t.id, name: v.name, campaign_id: v.campaign_id, min_amount: v.min_amount, gift_kind: v.gift_kind, amount_rule: v.amount_rule, enabled: v.enabled, background: v.background || t.background, width: t.width, height: t.height, fields: t.fields } }); modal.close(); toast('Đã lưu mẫu'); route(); }
      catch (x) { const er = $('.err', m); er.textContent = x.message; er.hidden = false; }
    });
    $('#delT', m)?.addEventListener('click', async () => { if (!confirm('Xóa mẫu này?')) return; try { await api('/api/admin/templates', { action: 'delete', id: t.id }); modal.close(); toast('Đã xóa mẫu'); route(); } catch (x) { fail(x); } });
    list(); props(); redraw();
  }

  // ---------- Giấy chứng nhận ----------
  const SRC = { auto: 'Tự động (sao kê)', manual: 'Cấp tay', signed: 'Nhập giấy đã ký', import: 'Nhập từ bảng tính' };
  let certState = { q: '', campaign: '', source: '', status: '', page: 1 };
  async function certsView(main, arg) {
    await loadCampaigns();
    if (arg && arg.startsWith('c')) certState = { ...certState, campaign: arg.slice(1), page: 1 };
    else if (arg && arg.startsWith('q')) certState = { q: arg.slice(1), campaign: '', source: '', status: '', page: 1 };
    main.innerHTML = top('Giấy chứng nhận', 'Tra cứu, cấp mới, chỉnh sửa (giữ nguyên mã, lưu lịch sử) và thu hồi.', canEdit() ? '<button class="btn accent" id="newG">+ Cấp giấy</button><button class="btn ghost" id="importG">+ Nhập giấy đã ký</button><button class="btn ghost" id="bulkG">Cấp hàng loạt</button>' : '') +
      `<form class="filters" id="gf"><input type="search" name="q" value="${esc(certState.q)}" placeholder="Mã giấy, họ tên hoặc số điện thoại"><select name="campaign">${campOptions().map(([v, l]) => `<option value="${v}"${String(v) === certState.campaign ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><select name="source"><option value="">Mọi nguồn</option>${Object.entries(SRC).map(([k, l]) => `<option value="${k}"${k === certState.source ? ' selected' : ''}>${l}</option>`).join('')}</select><select name="status"><option value="">Mọi trạng thái</option><option value="valid"${certState.status === 'valid' ? ' selected' : ''}>Hiệu lực</option><option value="revoked"${certState.status === 'revoked' ? ' selected' : ''}>Đã thu hồi</option></select><button class="btn">Lọc</button></form><div class="card"><div id="glist"><p class="empty">Đang tải…</p></div></div>`;
    $('#gf').addEventListener('submit', e => { e.preventDefault(); certState = { ...certState, ...formData(e.target), page: 1 }; loadCerts(); });
    $('#newG')?.addEventListener('click', () => issueForm(certState.campaign));
    $('#importG')?.addEventListener('click', () => signedImportForm(certState.campaign));
    $('#bulkG')?.addEventListener('click', () => bulkForm(certState.campaign));
    await loadCerts();
    if (arg && arg.startsWith('new') && canEdit()) issueForm(arg.slice(3));
  }
  let certRequest = 0;
  async function loadCerts() {
    const seq = ++certRequest;
    const p = new URLSearchParams(Object.entries(certState).filter(([, v]) => v !== '' && v !== undefined));
    const d = await api('/api/admin/certificates?' + p);
    const box = $('#glist');
    if (!box || seq !== certRequest) return;
    box.innerHTML = `<div class="row" id="selectionBar" hidden><strong id="selectedCount" aria-live="polite"></strong>${canEdit() ? '<button class="btn sm accent" id="mailSelected">Gửi email</button>' : ''}<button class="btn sm ghost" id="copyLinks">Sao chép liên kết</button><button class="btn sm ghost" id="clearSelection">Bỏ chọn</button></div><div class="tbl"><table><thead><tr><th><input type="checkbox" id="selectPage" aria-label="Chọn tất cả giấy trên trang này" ${d.items.length ? '' : 'disabled'}></th><th>Mã giấy</th><th>Họ tên</th><th>Dự án</th><th>Ghi nhận</th><th>Ngày cấp</th><th>Nguồn</th><th></th></tr></thead><tbody>${d.items.map(c => `<tr><td><input type="checkbox" data-select="${c.id}" aria-label="Chọn giấy ${esc(c.code)}"></td><td><a href="${esc(c.url)}" target="_blank"><code>${esc(c.code)}</code></a>${c.status === 'revoked' ? '<br><span class="tag bad">Đã thu hồi</span>' : ''}</td><td><b>${esc(c.name)}</b><span class="sub">${esc(c.org)}${c.phone ? ' · ' + esc(c.phone) : ''}</span></td><td>${esc(c.campaign_name)}</td><td>${c.amount ? vnd(c.amount) : esc(c.amount_text || '—')}</td><td>${dmy(c.issued_date)}</td><td><span class="tag mute">${esc(SRC[c.source] || c.source)}</span>${c.doc_file ? `<br><span class="tag ${c.doc_type === 'digital' ? 'ok' : ''}">${c.doc_type === 'digital' ? 'PDF ký số' : 'Scan ký tay'}</span>` : ''}${c.file_url ? `<br><a href="${esc(c.file_url)}" target="_blank" class="sub">Bản gốc ↗</a>` : ''}</td><td class="acts">${canEdit() ? `<button class="btn sm ghost" data-g="${c.id}">Sửa</button> ${c.status === 'valid' ? `<button class="btn sm ghost" data-mail="${c.id}">Gửi email</button>` : ''} ${c.status === 'revoked' ? `<button class="btn sm ghost" data-restore="${c.id}">Khôi phục</button>` : `<button class="btn sm danger" data-revoke="${c.id}">Thu hồi</button>`}` : ''}${isSuper() ? ` <button class="btn sm danger" data-delg="${c.id}">Xóa</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">Không có giấy phù hợp.</td></tr>'}</tbody></table></div><div class="pager"><span>${d.total} giấy · trang ${d.page}/${d.pages}</span><button class="btn sm ghost" id="pv" ${d.page <= 1 ? 'disabled' : ''}>‹ Trước</button><button class="btn sm ghost" id="nx" ${d.page >= d.pages ? 'disabled' : ''}>Sau ›</button></div>`;
    const boxes = $$('[data-select]', box);
    const selected = () => d.items.filter((_, i) => boxes[i].checked);
    const pageCheck = $('#selectPage', box);
    function syncSelection() {
      const count = selected().length;
      $('#selectionBar', box).hidden = !count;
      $('#selectedCount', box).textContent = 'Đã chọn ' + count + ' giấy';
      if ($('#mailSelected', box)) $('#mailSelected', box).disabled = !count || selected().some(c => c.status !== 'valid');
      pageCheck.checked = count > 0 && count === boxes.length;
      pageCheck.indeterminate = count > 0 && count < boxes.length;
    }
    function selectPage(value) {
      boxes.forEach(input => { input.checked = value; });
      syncSelection();
    }
    pageCheck.onchange = () => selectPage(pageCheck.checked);
    boxes.forEach(input => { input.onchange = syncSelection; });
    $('#mailSelected', box)?.addEventListener('click', () => composeCertEmail(selected(), d.mailReady).catch(fail));
    $$('[data-mail]', box).forEach(button => {
      button.onclick = () => composeCertEmail([d.items.find(c => c.id == button.dataset.mail)], d.mailReady).catch(fail);
    });
    $('#clearSelection', box).onclick = () => selectPage(false);
    $('#copyLinks', box).onclick = async () => {
      try {
        await navigator.clipboard.writeText(selected().map(c => new URL(c.url, location.origin).href).join('\n'));
        toast('Đã sao chép liên kết các giấy đã chọn');
      } catch (e) { fail(e); }
    };
    $('#pv').onclick = () => { certState.page--; loadCerts(); };
    $('#nx').onclick = () => { certState.page++; loadCerts(); };
    $$('[data-g]', box).forEach(b => b.onclick = () => editCert(d.items.find(c => c.id == b.dataset.g)));
    $$('[data-revoke]', box).forEach(b => b.onclick = async () => { const reason = prompt('Lý do thu hồi (hiển thị trên trang xác thực):'); if (!reason) return; try { await api('/api/admin/certificates', { action: 'revoke', id: b.dataset.revoke, reason }); toast('Đã thu hồi'); loadCerts(); } catch (x) { fail(x); } });
    $$('[data-delg]', box).forEach(b => b.onclick = async () => { const c = d.items.find(x => x.id == b.dataset.delg); if (!confirm(`Xóa hẳn giấy ${c.code} của ${c.name}?\n\nMã này sẽ báo "không xác thực được". Nếu giấy cấp đúng nhưng không còn hiệu lực, nên Thu hồi thay vì xóa.`)) return; try { await api('/api/admin/certificates', { action: 'delete', id: c.id }); toast('Đã xóa giấy'); loadCerts(); } catch (x) { fail(x); } });
    $$('[data-restore]', box).forEach(b => b.onclick = async () => { try { await api('/api/admin/certificates', { action: 'restore', id: b.dataset.restore }); toast('Đã khôi phục'); loadCerts(); } catch (x) { fail(x); } });
  }
  async function composeCertEmail(items, ready) {
    const { defaultSubject, defaultMessage, renderEmail } = await import('/admin/certificate-email.mjs');
    const drafts = items.map(cert => ({ cert, token: crypto.randomUUID(), sent: false }));
    const m = modal.open(`<h2>Gửi giấy chứng nhận qua email</h2><form id="mailForm">
      <fieldset style="border:0;padding:0;margin:0"><legend>Người nhận</legend>
      ${items.map((c, i) => `<div class="fg">${field('to' + i, c.name + ' · ' + c.code, c.recipient_email || '', { type: 'email', required: true, max: 254 })}<span data-result="${i}" role="status"></span></div>`).join('')}
      ${field('subject', 'Tiêu đề', defaultSubject, { required: true, max: 180 })}
      ${field('message', 'Lời nhắn', defaultMessage, { type: 'textarea', required: true, max: 3000 })}
      ${field('sample', 'Xem trước thư của', '0', { options: items.map((c, i) => [i, c.name + ' · ' + c.code]) })}
      <iframe title="Xem trước email" sandbox="" style="width:100%;height:410px;border:1px solid #dbe4f1;border-radius:12px"></iframe>
      </fieldset><p class="hint" id="mailStatus" role="status"></p><button class="btn accent" type="submit">Gửi ${items.length} email</button></form>`, true);
    const form = $('#mailForm', m), inputs = form.elements, send = $('button[type=submit]', form);
    const status = $('#mailStatus', form);
    function preview() {
      $('iframe', form).srcdoc = renderEmail(items[Number(inputs.sample.value)], inputs.subject.value, inputs.message.value).html;
    }
    form.oninput = preview;
    inputs.sample.onchange = preview;
    preview();
    if (!ready) {
      status.textContent = 'Có thể xem trước thư. Để gửi, cần cấu hình RESEND_API_KEY và CERT_EMAIL_FROM trên Cloudflare Pages.';
      send.disabled = true;
    }
    form.onsubmit = async e => {
      e.preventDefault();
      if (send.disabled || !ready) return;
      const subject = inputs.subject.value.trim(), message = inputs.message.value.trim();
      if (!subject || !message) return toast('Vui lòng nhập tiêu đề và lời nhắn.', true);
      send.disabled = true;
      const group = $('fieldset', form);
      group.disabled = true;
      m.dataset.sending = '1';
      try {
        for (const [i, draft] of drafts.entries()) {
          if (draft.sent) continue;
          const recipient = inputs['to' + i], to = recipient.value.trim();
          const payload = JSON.stringify([to, subject, message]);
          if (draft.payload !== payload) draft.token = crypto.randomUUID();
          draft.payload = payload;
          const result = $(`[data-result="${i}"]`, form);
          result.textContent = 'Đang gửi…';
          try {
            await api('/api/admin/certificate-email', { id: draft.cert.id, to, subject, message, token: draft.token });
            draft.sent = true;
            recipient.disabled = true;
            result.textContent = 'Đã gửi đến dịch vụ email';
          } catch (err) { result.textContent = err.message; }
        }
      } finally {
        delete m.dataset.sending;
        group.disabled = false;
        const remaining = drafts.filter(d => !d.sent).length;
        status.textContent = 'Dịch vụ đã tiếp nhận ' + (drafts.length - remaining) + '/' + drafts.length + ' thư.';
        send.textContent = remaining ? 'Gửi lại ' + remaining + ' thư còn lại' : 'Đã gửi';
        send.disabled = !remaining;
      }
    };
  }
  function tplOptions(campId, gift = 'money', current = null) {
    const linked = campaigns.find(c => c.id == campId)?.ext_ref?.startsWith('khuyendoc:');
    const options = [['auto', 'Tự chọn theo dự án và hình thức ủng hộ']];
    if (!linked || current === 0) options.push(['0', 'Mẫu mặc định của hệ thống']);
    for (const t of tplMeta?.templates || []) {
      const scope = linked ? t.campaign_id === -1 : !t.campaign_id || t.campaign_id == campId;
      if (t.id === current || (scope && t.enabled && (!t.gift_kind || t.gift_kind === gift))) options.push([t.id, t.name]);
    }
    return options;
  }
  function refreshOptions(select, campaign, gift) {
    select.replaceChildren(...tplOptions(campaign, gift).map(([value, label]) => new Option(label, value)));
  }
  async function issueForm(campId) {
    tplMeta = await api('/api/admin/templates');
    const m = modal.open(`<h2>Cấp Giấy chứng nhận</h2><form id="iform">${field('gift', 'Hình thức ủng hộ', 'money', {options:[['money','Tiền hoặc chương trình'],['items','Hiện vật']]})}${field('campaign_id', 'Dự án, chương trình', campId || '0', { options: campOptions(false) })}${field('name', 'Họ và tên *', '', { required: true, max: 160 })}<div class="fg">${field('phone', 'Số điện thoại', '', { help: 'Dùng để tra cứu; trên giấy được che bớt.' })}${field('org', 'Chức vụ, đơn vị', '', { max: 200 })}</div><div class="fg">${field('address','Địa chỉ','',{max:250})}${field('items','Hiện vật thực nhận (mỗi dòng một loại, số lượng nếu có)','',{type:'textarea',ph:'20 cuốn sách\n2 bộ máy tính\nĐồ dùng học tập',max:4000})}${field('amount', 'Số tiền (VNĐ)', '', { ph: 'Để trống nếu không quy ra tiền' })}${field('amount_text', 'Hoặc nội dung ghi nhận', '', { ph: 'VD: Đã tham gia trồng 20 cây' })}</div><div class="fg">${field('issued_date', 'Ngày cấp', new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10), { type: 'date' })}${field('code', 'Mã giấy (để trống để tự tạo)', '', { max: 40 })}</div>${field('template_id', 'Mẫu giấy', 'auto', { options: tplOptions(campId) })}${field('file_url', 'Đường dẫn bản gốc (nếu có, https://…)', '')}${field('note', 'Ghi chú nội bộ', '', { max: 500 })}<p class="err" hidden></p><div class="modal-acts"><button class="btn">Cấp giấy</button></div></form>`);
    const fields = $('#iform', m).elements;
    function updateGift() {
      const items = fields.gift.value === 'items';
      for (const key of ['amount','amount_text','items']) fields[key].closest('label').hidden = key === 'items' ? !items : items;
      fields.items.required = items;
      refreshOptions(fields.template_id, fields.campaign_id.value, fields.gift.value);
    }
    fields.gift.onchange = fields.campaign_id.onchange = updateGift;
    updateGift();
    $('#iform', m).addEventListener('submit', async e => {
      e.preventDefault();
      const v = formData(e.target);
      if (v.gift === 'items') { v.amount = ''; v.amount_text = v.items.trim(); }
      try {
        const d = await api('/api/admin/certificates', { action: 'create', campaign: v.campaign_id, record: v });
        if (d.errors.length) throw new Error(d.errors.join('; '));
        const c = d.created[0];
        $('.modal-body').innerHTML = `<h2>Đã cấp giấy</h2><p>Mã giấy <code>${esc(c.code)}</code></p><p>Đường dẫn xác thực (in vào QR, gửi cho người nhận):<br><input class="f" style="width:100%;padding:8px" readonly value="${esc(location.origin + c.url)}"></p><div class="modal-acts"><a class="btn" href="${esc(c.url)}" target="_blank">Xem giấy</a><button class="btn ghost" id="addDoc">Tải tệp giấy đã cấp (scan / PDF ký số)</button><button class="btn ghost" id="again">Cấp giấy khác</button></div>`;
        $('#again').onclick = () => issueForm(v.campaign_id);
        $('#addDoc').onclick = async () => { const d2 = await api('/api/admin/certificates?q=' + encodeURIComponent(c.code)); const it = d2.items.find(x => x.code === c.code); if (it) editCert(it); };
        if ($('#glist')) loadCerts();
      } catch (x) { const er = $('.err', m); er.textContent = x.message; er.hidden = false; }
    });
  }

  // Nhập giấy đã ký tay (scan) hoặc PDF ký số trong một lần: lưu tệp + cấp mã cùng một giao dịch.
  // Giữ nguyên biểu mẫu cấp giấy, sửa giấy và chức năng kiểm tra chữ ký hiện có.
  async function signedImportForm(campId) {
    const kinds = [['giay-chung-nhan', 'Giấy chứng nhận'], ['giay-khen', 'Giấy khen'], ['khac', 'Khác']];
    const today = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
    const m = modal.open(`<h2>Nhập giấy đã ký</h2><p class="hint">Dùng cho giấy đã ký tay trên bản giấy (scan lại) hoặc PDF đã ký số bên ngoài hệ thống. Chỉ quản trị viên được đưa bản gốc vào kho lưu trữ; hệ thống tự cấp mã và trang xác thực riêng.</p>
      <form id="signedForm">
        ${field('campaign_id', 'Dự án, chương trình', campId || '0', { options: campOptions(false) })}
        ${field('name', 'Họ và tên người nhận *', '', { required: true, max: 160 })}
        <div class="fg">${field('phone', 'Số điện thoại (để tra cứu)', '')}${field('org', 'Chức vụ, đơn vị', '', { max: 200 })}</div>
        <div class="fg">${field('amount', 'Số tiền (VNĐ, nếu có)', '')}${field('amount_text', 'Nội dung ghi nhận', '', { max: 200 })}</div>
        <div class="fg">${field('issued_date', 'Ngày cấp trên bản gốc', today, { type: 'date', required: true })}${field('code', 'Mã trên giấy (nếu đã có)', '', { max: 80, help: 'Để trống để hệ thống tự tạo mã xác thực.' })}</div>
        <div class="fg">
          <label class="f"><span>Loại giấy</span><select id="signedKind">${kinds.map(([v,l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
          <label class="f" id="signedKindOther" hidden><span>Loại giấy khác</span><input id="signedKindLabel" placeholder="Ví dụ: Thư cảm ơn, quyết định khen thưởng"></label>
        </div>
        <div class="row" style="margin-bottom:10px"><label class="chk"><input type="radio" name="signedType" value="scan" checked> Scan có chữ ký tay</label><label class="chk"><input type="radio" name="signedType" value="digital"> PDF có chữ ký số</label></div>
        <label class="f"><span>Tệp giấy đã ký *</span><input id="signedFile" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp"><small>Ảnh JPG/PNG/WEBP hoặc PDF, tối đa 15 MB. Tệp lưu riêng tư, chỉ xem qua đường dẫn xác thực.</small></label>
        ${field('note', 'Ghi chú nội bộ', '', { max: 500 })}
        <p class="sub">Bản scan được ghi nhận là tệp do quản trị viên Fly To Sky tải lên (không phải chứng thực chữ ký viết tay). PDF ký số được kiểm tra như hiện tại và có thể đối chiếu tại NEAC; hệ thống giữ nguyên từng byte của tệp đã ký.</p>
        <p class="err" id="signedError" hidden></p>
        <div class="modal-acts"><button class="btn" type="submit" id="signedSubmit">Tải lên & đăng ký xác thực</button></div>
      </form>`, true);
    const form = $('#signedForm', m), fileInput = $('#signedFile', m);
    $('#signedKind', m).onchange = e => { $('#signedKindOther', m).hidden = e.target.value !== 'khac'; };
    form.querySelectorAll('[name=signedType]').forEach(radio => {
      radio.onchange = () => {
        const digital = form.querySelector('[name=signedType]:checked').value === 'digital';
        fileInput.accept = digital ? 'application/pdf' : 'application/pdf,image/jpeg,image/png,image/webp';
        fileInput.value = '';
      };
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const err = $('#signedError', m), btn = $('#signedSubmit', m);
      err.hidden = true;
      const file = fileInput.files[0];
      const type = form.querySelector('[name=signedType]:checked').value;
      if (!file || file.size === 0 || file.size > 15e6) {
        err.textContent = 'Chọn tệp hợp lệ, tối đa 15 MB.'; err.hidden = false; return;
      }
      if (type === 'digital' && !/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
        err.textContent = 'Chữ ký số chỉ hỗ trợ tệp PDF.'; err.hidden = false; return;
      }
      const kind = $('#signedKind', m).value, kindLabel = $('#signedKindLabel', m).value;
      if (kind === 'khac' && !kindLabel.trim()) {
        err.textContent = 'Vui lòng nhập tên loại giấy khác.'; err.hidden = false; return;
      }
      const fd = new FormData();
      fd.append('record', JSON.stringify(formData(form)));
      fd.append('type', type); fd.append('kind', kind); fd.append('kindLabel', kindLabel); fd.append('file', file);
      btn.disabled = true; btn.textContent = 'Đang kiểm tra và lưu bản gốc…';
      try {
        const d = await api('/api/admin/cert-import', fd);
        const c = d.created;
        $('.modal-body').innerHTML = `<h2>Đã nhập giấy đã ký</h2><p class="hint">Bản gốc đã lưu và liên kết với mã giấy <code>${esc(c.code)}</code>. Người nhận có thể dùng đường dẫn này để xác thực và xem/tải tệp gốc.</p>
          ${d.warn ? `<p class="err">${esc(d.warn)}</p>` : ''}
          <label class="f"><span>Đường dẫn xác thực (có thể đưa vào mã QR)</span><input readonly value="${esc(location.origin + c.url)}"></label>
          <div class="modal-acts"><a class="btn" href="${esc(c.url)}" target="_blank" rel="noopener">Xem giấy & bản gốc</a><button class="btn ghost" id="moreSigned">Nhập giấy khác</button></div>`;
        $('#moreSigned').onclick = () => signedImportForm(form.elements.campaign_id.value);
        toast('Đã tải lên và đăng ký xác thực');
        if ($('#glist')) loadCerts();
      } catch (x) {
        err.textContent = x.message || 'Không thể lưu giấy. Vui lòng thử lại.';
        err.hidden = false;
      } finally { btn.disabled = false; btn.textContent = 'Tải lên & đăng ký xác thực'; }
    });
  }

  async function bulkForm(campId) {
    tplMeta = tplMeta || await api('/api/admin/templates');
    if (!campaigns.length) await loadCampaigns();
    const today = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
    const COLS = ['Họ tên', 'Số điện thoại', 'Số tiền hoặc nội dung ghi nhận', 'Chức vụ, đơn vị', 'Ngày cấp', 'Số quy đổi'];
    const m = modal.open(`<h2>Cấp hàng loạt</h2><div class="hint"><p>Dán từ Excel/Google Sheets, mỗi dòng một người, các cột theo thứ tự:</p><p><code>${COLS.join(' | ')}</code></p><p>Chỉ <b>Họ tên</b> là bắt buộc. <b>Ngày cấp</b> ghi dạng 06/11/2026; để trống thì lấy ngày mặc định bên dưới. <b>Số quy đổi</b> (số cây, số sách…) chỉ cần ghi số; để trống thì tự tính theo đơn giá của dự án. Ngăn cách bằng Tab (dán từ bảng tính) hoặc dấu |. Tối đa 500 dòng mỗi lần.</p></div><form id="bform">${field('campaign_id', 'Dự án, chương trình', campId || '0', { options: campOptions(false) })}<p class="sub" id="unitHint"></p>${field('template_id', 'Mẫu giấy', 'auto', { options: tplOptions(campId) })}${field('issued_date', 'Ngày cấp mặc định (cho dòng không ghi ngày)', today, { type: 'date' })}${check('header', 'Dòng đầu là tiêu đề cột (bỏ qua)', false)}${field('rows', 'Danh sách', '', { type: 'textarea', rows: 8, required: true, ph: 'Nguyễn Văn An\t0935939446\t500000\tGiám đốc Công ty ABC\t06/11/2026\t10' })}<div id="bprev"></div><p class="err" hidden></p><div class="modal-acts"><button class="btn" id="bgo">Cấp giấy</button></div></form>`, true);
    const f = $('#bform', m);
    const real = d => { const t = new Date(d + 'T00:00:00Z'); return !isNaN(t) && t.toISOString().slice(0, 10) === d ? d : ''; };
    const iso = t => { if (!t) return ''; let x = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (x) return real(`${x[1]}-${x[2].padStart(2, '0')}-${x[3].padStart(2, '0')}`); x = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); return x ? real(`${x[3]}-${x[2].padStart(2, '0')}-${x[1].padStart(2, '0')}`) : ''; };
    const money = t => /^[\d.,\s]+(đ|vnđ|vnd)?$/i.test(t) ? Number(t.replace(/\D/g, '')) || 0 : 0;
    const parse = () => {
      const v = formData(f), camp = campaigns.find(c => String(c.id) === String(v.campaign_id));
      const price = Number(camp?.unit_price) || 0, unit = camp?.unit_name || '';
      $('#unitHint', m).textContent = price && unit ? `Dự án quy đổi ${price.toLocaleString('vi-VN')}đ = 1 ${unit}: cột Số quy đổi để trống thì tự tính.` : '';
      let lines = v.rows.split(/\r?\n/).filter(l => l.trim());
      if (f.elements.header.checked) lines = lines.slice(1);
      return lines.map((l, i) => {
        const r = l.split(/\t|\|/).map(s => s.trim());
        const rec = { name: r[0] || '', phone: r[1] || '', amount: r[2] || '', org: r[3] || '', issued_date: r[4] || v.issued_date, units: r[5] || '' };
        const amt = money(rec.amount);
        const units = rec.units ? (/^[\d.,\s]+$/.test(rec.units) ? `${Number(rec.units.replace(/\D/g, '')).toLocaleString('vi-VN')} ${unit}`.trim() : rec.units) : (price && amt >= price ? `${Math.floor(amt / price).toLocaleString('vi-VN')} ${unit} (tự tính)` : '');
        const errs = [];
        if (!rec.name) errs.push('thiếu họ tên');
        if (r[4] && !iso(r[4])) errs.push(`ngày "${r[4]}" chưa đúng`);
        return { i: i + 1, rec, amt, units, date: iso(rec.issued_date), errs };
      });
    };
    const preview = () => {
      const rows = parse(), bad = rows.filter(r => r.errs.length);
      $('#bprev', m).innerHTML = rows.length ? `<p class="sub"><b>${rows.length}</b> dòng${bad.length ? ` · <span class="danger-link">${bad.length} dòng cần sửa</span>` : ''} · xem trước ${Math.min(rows.length, 100)} dòng đầu:</p><div class="tbl" style="max-height:260px;overflow:auto"><table><thead><tr><th>#</th><th>Họ tên</th><th>Chức vụ, đơn vị</th><th>SĐT</th><th>Ghi nhận</th><th>Quy đổi</th><th>Ngày cấp</th></tr></thead><tbody>${rows.slice(0, 100).map(r => `<tr${r.errs.length ? ' style="background:#fdecea"' : ''}><td>${r.i}</td><td><b>${esc(r.rec.name)}</b>${r.errs.length ? `<span class="sub danger-link">${esc(r.errs.join(', '))}</span>` : ''}</td><td>${esc(r.rec.org)}</td><td>${esc(r.rec.phone)}</td><td>${r.amt ? vnd(r.amt) : esc(r.rec.amount || '—')}</td><td>${esc(r.units || '—')}</td><td>${r.date ? dmy(r.date) : '—'}</td></tr>`).join('')}</tbody></table></div>` : '';
      return rows;
    };
    f.addEventListener('input', preview); f.addEventListener('change', preview);
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const v = formData(f), rows = preview(), bad = rows.filter(r => r.errs.length);
      if (!rows.length) return;
      if (bad.length) { const er = $('.err', m); er.textContent = `Còn ${bad.length} dòng cần sửa (tô đỏ trong bảng xem trước).`; er.hidden = false; return; }
      if (rows.length > 500) { const er = $('.err', m); er.textContent = 'Tối đa 500 dòng mỗi lần.'; er.hidden = false; return; }
      if (!confirm(`Cấp ${rows.length} giấy chứng nhận?`)) return;
      const records = rows.map(r => ({ ...r.rec, issued_date: r.date || v.issued_date }));
      try {
        const d = await api('/api/admin/certificates', { action: 'bulk', campaign: v.campaign_id, template_id: v.template_id, records });
        $('.modal-body').innerHTML = `<h2>Đã cấp ${d.created.length} giấy</h2>${d.errors.length ? `<p class="err">${d.errors.map(esc).join('<br>')}</p>` : ''}<div class="tbl"><table><tbody>${d.created.map(c => `<tr><td><code>${esc(c.code)}</code></td><td>${esc(location.origin + c.url)}</td></tr>`).join('')}</tbody></table></div><div class="modal-acts"><button class="btn" id="cpy">Chép danh sách</button></div>`;
        $('#cpy').onclick = () => navigator.clipboard.writeText(d.created.map(c => `${c.code}\t${location.origin + c.url}`).join('\n')).then(() => toast('Đã chép'));
        loadCerts();
      } catch (x) { const er = $('.err', m); er.textContent = x.message; er.hidden = false; }
    });
    preview();
  }
  // Tệp giấy đã cấp ở nơi khác: chỉ nhận bản scan có chữ ký tay, hoặc PDF có chữ ký số (kiểm tra ngay khi tải).
  const KINDS = [['giay-khen', 'Giấy khen'], ['giay-chung-nhan', 'Giấy chứng nhận'], ['khac', 'Khác']];
  function docSection(c) {
    const kind = (c.doc_kind || 'giay-chung-nhan').startsWith('khac:') ? 'khac' : (c.doc_kind || 'giay-chung-nhan');
    const fileUrl = c.doc_file ? `/api/cert-file?code=${encodeURIComponent(c.code)}&s=${c.sig}` : '';
    return `<div class="sect" id="docBox"><b>Tệp giấy đã cấp</b><p class="sub">Dùng khi giấy được cấp ở nơi khác và muốn đưa vào để tra cứu. Chỉ nhận: <b>bản scan giấy có chữ ký tay</b> (ảnh hoặc PDF), hoặc <b>PDF có chữ ký số</b> hợp lệ theo Trung tâm Chứng thực điện tử quốc gia (hệ thống kiểm tra chữ ký khi tải lên).</p>${c.doc_file ? `<p class="hint">Đang có: <a href="${esc(fileUrl)}" target="_blank">${c.doc_type === 'digital' ? 'PDF ký số' : 'Bản scan ký tay'} ↗</a> <button type="button" class="btn sm link" id="docDel">Gỡ tệp</button></p>` : ''}<div class="fg"><label class="f"><span>Loại giấy</span><select id="docKind">${KINDS.map(([k, l]) => `<option value="${k}"${k === kind ? ' selected' : ''}>${l}</option>`).join('')}</select></label><label class="f" id="docKindL"${kind === 'khac' ? '' : ' hidden'}><span>Tên loại giấy</span><input id="docKindLabel" value="${esc((c.doc_kind || '').startsWith('khac:') ? c.doc_kind.slice(5) : '')}" placeholder="VD: Thư cảm ơn, Quyết định khen thưởng"></label></div><div class="row" style="margin-bottom:10px"><label class="chk"><input type="radio" name="docType" value="scan"${c.doc_type !== 'digital' ? ' checked' : ''}> Bản scan có chữ ký tay</label><label class="chk"><input type="radio" name="docType" value="digital"${c.doc_type === 'digital' ? ' checked' : ''}> PDF có chữ ký số</label></div><div class="row"><input type="file" id="docFile" accept="application/pdf,image/jpeg,image/png,image/webp"><button type="button" class="btn sm" id="docUp">Tải lên & kiểm tra</button></div><div id="docOut"></div></div>`;
  }
  function sigHtml(sig) {
    if (!sig?.signatures?.length) return '';
    return sig.signatures.map(s => s.error ? `<p class="err">${esc(s.error)}</p>` : `<p class="sub">Người ký: <b>${esc(s.signer.name)}</b> ${esc(s.signer.uid)} · CA: ${esc(s.ca)} · Chuỗi: ${esc((s.chain || []).join(' → '))} · Ký lúc ${esc(s.signingTime ? new Date(s.signingTime).toLocaleString('vi-VN') : '—')}<br>${s.integrity ? '✓ Nguyên vẹn' : '✗ Bị sửa'} · ${s.signatureValid ? '✓ Chữ ký khớp' : '✗ Chữ ký sai'} · ${s.trustedRoot ? '✓ Chuỗi tin cậy quốc gia' : '✗ Không thuộc chuỗi quốc gia'}</p>`).join('');
  }
  function bindDoc(m, c) {
    const box = $('#docBox', m); if (!box) return;
    $('#docKind', box).onchange = e => { $('#docKindL', box).hidden = e.target.value !== 'khac'; };
    $('#docDel', box)?.addEventListener('click', async () => { if (!confirm('Gỡ tệp giấy này?')) return; try { await api('/api/admin/cert-file?id=' + c.id, null, 'DELETE'); toast('Đã gỡ tệp'); modal.close(); loadCerts(); } catch (x) { fail(x); } });
    $('#docUp', box).onclick = async e => {
      const f = $('#docFile', box).files[0], out = $('#docOut', box);
      if (!f) return toast('Chọn tệp trước', true);
      const fd = new FormData();
      fd.append('id', c.id); fd.append('kind', $('#docKind', box).value); fd.append('kindLabel', $('#docKindLabel', box).value); fd.append('type', box.querySelector('[name=docType]:checked').value); fd.append('file', f);
      e.target.disabled = true; out.innerHTML = '<p class="sub">Đang tải lên và kiểm tra…</p>';
      try {
        const r = await fetch('/api/admin/cert-file', { method: 'POST', body: fd }), d = await r.json();
        if (!r.ok) { out.innerHTML = `<p class="err">${esc(d.error)}</p>${sigHtml(d.sig)}`; return; }
        out.innerHTML = `<p class="hint"><b>Đã lưu tệp.</b> ${d.sig ? esc(d.sig.summary) : 'Bản scan có chữ ký tay.'}</p>${d.warn ? `<p class="err">${esc(d.warn)}</p>` : ''}${sigHtml(d.sig)}`;
        toast('Đã tải tệp giấy'); if ($('#glist')) loadCerts();
      } catch (x) { out.innerHTML = `<p class="err">${esc(x.message)}</p>`; } finally { e.target.disabled = false; }
    };
  }
  async function editCert(c) {
    tplMeta = tplMeta || await api('/api/admin/templates');
    const hist = JSON.parse(c.history || '[]');
    const m = modal.open(`<h2>Sửa giấy <code>${esc(c.code)}</code></h2><p class="hint">Mã giấy và mã xác thực giữ nguyên. Mỗi lần sửa thông tin được lưu vào lịch sử; trang xác thực ghi rõ số lần điều chỉnh.</p><form id="eform">${field('campaign_id', 'Dự án, chương trình', c.campaign_id, { options: campOptions(false) })}${field('campaign_name', 'Tên dự án in trên giấy', c.campaign_name)}${field('name', 'Họ và tên *', c.name, { required: true })}<div class="fg">${field('phone', 'Số điện thoại', c.phone)}${field('org', 'Chức vụ, đơn vị', c.org)}${field('address','Địa chỉ',c.address,{max:250})}</div><div class="fg">${field('amount', 'Số tiền (VNĐ)', c.amount ?? '')}${field('amount_text', 'Hoặc nội dung ghi nhận', c.amount_text)}</div>${field('units', 'Số quy đổi (VD: 20 cây)', c.units || '', { help: 'Để trống thì tự tính theo số tiền và đơn giá quy đổi của dự án.' })}<div class="fg">${field('issued_date', 'Ngày cấp', c.issued_date, { type: 'date' })}${field('template_id', 'Mẫu giấy', c.template_id, { options: tplOptions(c.campaign_id,c.gift || 'money',c.template_id).filter(o => o[0] !== 'auto') })}</div>${field('file_url', 'Đường dẫn bản gốc', c.file_url)}${field('note', 'Ghi chú nội bộ', c.note)}${field('reason', 'Lý do điều chỉnh', '', { ph: 'VD: Sai chính tả họ tên theo yêu cầu người nhận' })}${docSection(c)}${hist.length ? `<details class="sect"><summary>Lịch sử điều chỉnh (${hist.length})</summary>${hist.map(h => `<p class="sub">${dmy(h.at)} · ${esc(h.by)}: trước đó “${esc(h.old?.name)}”, ${esc(h.old?.amount ?? h.old?.amount_text ?? '')}${h.reason ? ' — ' + esc(h.reason) : ''}</p>`).join('')}</details>` : ''}<p class="err" hidden></p><div class="modal-acts">${isSuper() ? '<button type="button" class="btn danger" id="delG">Xóa hẳn</button>' : ''}<a class="btn ghost" href="${esc(c.url)}" target="_blank">Xem giấy</a><button class="btn">Lưu</button></div></form>`);
    bindDoc(m, c);
    $('#eform', m).addEventListener('submit', async e => {
      e.preventDefault();
      const v = formData(e.target);
      try { await api('/api/admin/certificates', { action: 'update', id: c.id, reason: v.reason, record: v }); modal.close(); toast('Đã lưu'); loadCerts(); }
      catch (x) { const er = $('.err', m); er.textContent = x.message; er.hidden = false; }
    });
    $('#delG', m)?.addEventListener('click', async () => { if (!confirm('Xóa hẳn giấy ' + c.code + '? Mã này sẽ báo "không xác thực được". Thường nên Thu hồi thay vì xóa.')) return; try { await api('/api/admin/certificates', { action: 'delete', id: c.id }); modal.close(); toast('Đã xóa'); loadCerts(); } catch (x) { fail(x); } });
  }

  // ---------- Nhật ký xác thực ----------
  const VK = { invalid: ['Mã sai / không có', 'bad'], revoked: ['Giấy đã thu hồi', 'bad'], mismatch: ['Giấy giả / bị sửa', 'bad'], unsure: ['Chưa so được', 'warn'], no_qr: ['Không đọc được QR', 'warn'], foreign: ['QR lạ', 'bad'], reported: ['Báo cáo', 'warn'] };
  let logState = { status: 'new', page: 1 };
  async function logsView(main) {
    const d = await api('/api/admin/verify-logs?' + new URLSearchParams(logState));
    main.innerHTML = top('Nhật ký xác thực', 'Các lần kiểm tra giấy bị sai hoặc lỗi: giấy tải lên không khớp giấy gốc, mã sai, giấy đã thu hồi, mã QR lạ, không đọc được QR. Lần kiểm tra đúng không được lưu.') +
      `<div class="filters">${[['new', 'Chờ xử lý'], ['checked', 'Đã xử lý'], ['all', 'Tất cả']].map(([k, l]) => `<button class="btn sm ${k === logState.status ? '' : 'ghost'}" data-st="${k}">${l}</button>`).join('')}</div><div class="card tbl"><table><thead><tr><th>Thời gian</th><th>Kết quả</th><th>Mã giấy</th><th>Chi tiết</th><th>Ảnh</th><th>Nguồn</th><th></th></tr></thead><tbody>${d.items.map(r => `<tr><td>${esc(r.created_at)}</td><td><span class="tag ${VK[r.verdict]?.[1] || 'mute'}">${esc(VK[r.verdict]?.[0] || r.verdict)}</span><span class="sub">${r.kind === 'upload' ? 'Tải ảnh lên' : 'Mở đường dẫn'}</span></td><td>${r.code ? `<code>${esc(r.code)}</code>` : '—'}${r.qr && r.kind === 'upload' ? `<span class="sub" style="word-break:break-all">${esc(r.qr)}</span>` : ''}</td><td>${esc(r.detail)}${r.note ? `<span class="sub">Ghi chú: ${esc(r.note)} (${esc(r.checked_by)})</span>` : ''}</td><td>${r.image ? `<a href="/api/admin/verify-logs?image=${r.id}" target="_blank"><img src="/api/admin/verify-logs?image=${r.id}" alt="" style="width:110px;border-radius:6px;border:1px solid var(--line)"></a>` : '—'}</td><td class="sub">${esc(r.ip)}<br>${esc((r.ua || '').slice(0, 60))}</td><td class="acts">${canEdit() ? (r.status === 'new' ? `<button class="btn sm" data-chk="${r.id}">Đã xử lý</button>` : `<button class="btn sm ghost" data-reopen="${r.id}">Mở lại</button>`) : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Không có mục nào.</td></tr>'}</tbody></table><div class="pager"><span>${d.total} mục · trang ${d.page}/${d.pages}</span><button class="btn sm ghost" id="pv" ${d.page <= 1 ? 'disabled' : ''}>‹ Trước</button><button class="btn sm ghost" id="nx" ${d.page >= d.pages ? 'disabled' : ''}>Sau ›</button></div></div>`;
    $$('[data-st]', main).forEach(b => b.onclick = () => { logState = { status: b.dataset.st, page: 1 }; logsView(main); });
    $('#pv').onclick = () => { logState.page--; logsView(main); };
    $('#nx').onclick = () => { logState.page++; logsView(main); };
    $$('[data-chk]', main).forEach(b => b.onclick = async () => { const note = prompt('Ghi chú kết quả điều tra (không bắt buộc):') ?? null; if (note === null) return; try { await api('/api/admin/verify-logs', { action: 'check', id: b.dataset.chk, note }); logsView(main); } catch (x) { fail(x); } });
    $$('[data-reopen]', main).forEach(b => b.onclick = async () => { try { await api('/api/admin/verify-logs', { action: 'reopen', id: b.dataset.reopen }); logsView(main); } catch (x) { fail(x); } });
  }

  // ---------- Ghép ảnh Giấy chứng nhận ----------
  // Trang công khai chỉ hiện ảnh đã ghép (nền + chữ + chữ ký + QR thành một ảnh), không bao giờ gửi nền trống ra ngoài.
  // Việc ghép chạy ngầm ở trình duyệt quản trị (nơi được xem phôi) mỗi khi có giấy mới hoặc giấy vừa sửa.
  let qBusy = false, qAgain = false;
  async function kickQueue() {
    if (!me || !canEdit() || !window.FTSCert) return;
    if (qBusy) { qAgain = true; return; }
    qBusy = true;
    const st = document.getElementById('qState');
    try {
      for (let round = 0; round < 500; round++) {
        const d = await api('/api/admin/cert-render');
        if (st) { st.hidden = !d.left; st.textContent = `Đang tạo ảnh giấy: còn ${d.left}`; }
        if (!d.items.length) break;
        for (const it of d.items) {
          const c = document.createElement('canvas');
          await window.FTSCert.draw(c, { ...it, strict: true });
          const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.92));
          await api(`/api/admin/cert-render?id=${it.id}&ver=${encodeURIComponent(it.ver)}`, blob, 'POST');
        }
      }
    } catch (e) {
      console.warn(e);
      if (st) { st.hidden = false; st.textContent = 'Chưa tạo được ảnh giấy: ' + e.message; }
    } finally {
      qBusy = false;
      if (qAgain) { qAgain = false; kickQueue(); }
    }
  }

  // ---------- Đề xuất điều chỉnh thông tin GCN ----------
  const FST = { pending: ['Chờ xem xét', 'warn'], approved: ['Đã duyệt', 'ok'], rejected: ['Từ chối', 'mute'], replaced: ['Bị thay bằng đề xuất mới', 'mute'] };
  async function fixView(main, arg) {
    const view = arg || 'pending';
    const d = await api('/api/admin/cert-requests?status=' + view);
    const tabs = [['pending', `Chờ xem xét (${d.pending})`], ['approved', 'Đã duyệt'], ['rejected', 'Từ chối'], ['all', 'Tất cả']];
    const diff = (label, cur, nx) => nx === undefined ? `<span class="sub">${esc(label)}: ${esc(cur || '—')}</span>` : `<span class="sub">${esc(label)}: <s>${esc(cur || '—')}</s> → <b>${esc(nx || '—')}</b></span>`;
    main.innerHTML = top('Đề xuất điều chỉnh', 'Người nhận gửi từ trang xác thực (đã nhập đúng 4 số cuối điện thoại). Duyệt thì giấy được cập nhật, giữ nguyên mã; trang tra cứu ghi rõ thông tin đã điều chỉnh.') +
      `<div class="filters">${tabs.map(([k, l]) => `<a class="btn sm ${k === view ? '' : 'ghost'}" href="#de-xuat/${k}">${l}</a>`).join('')}</div>` +
      `<div class="card tbl"><table><thead><tr><th>Ngày gửi</th><th>Giấy</th><th>Đề xuất</th><th>Nội dung, lý do</th><th>Trạng thái</th></tr></thead><tbody>${d.items.map(r => `<tr><td>${dmy(r.created_at)}</td><td>${r.url ? `<a href="${esc(r.url)}" target="_blank"><code>${esc(r.code)}</code></a>` : `<code>${esc(r.code)}</code>`}<span class="sub">${esc(r.campaign_name || '')}</span></td><td>${diff('Họ tên', r.cur_name, r.changes.name)}${diff('Chức vụ, đơn vị', r.cur_org, r.changes.org)}</td><td>${esc(r.reason)}${r.contact ? `<span class="sub">Liên hệ: ${esc(r.contact)}</span>` : ''}</td><td><span class="tag ${(FST[r.status] || [])[1] || 'mute'}">${(FST[r.status] || [r.status])[0]}</span>${r.reply ? `<span class="sub">${esc(r.reply)}</span>` : ''}${r.handled_by ? `<span class="sub">${esc(r.handled_by)} · ${dmy(r.handled_at)}</span>` : ''}${r.status === 'pending' && canEdit() ? `<div class="row" style="margin-top:6px"><button class="btn sm" data-fok="${r.id}">Duyệt</button><button class="btn sm ghost" data-fno="${r.id}">Từ chối</button></div>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Không có đề xuất nào.</td></tr>'}</tbody></table></div>`;
    $$('[data-fok]', main).forEach(b => b.onclick = () => {
      const r = d.items.find(x => String(x.id) === b.dataset.fok);
      const m = modal.open(`<h2>Duyệt điều chỉnh giấy <code>${esc(r.code)}</code></h2><p class="hint">Lý do: ${esc(r.reason)}<br>Có thể sửa lại cho đúng trước khi duyệt. Họ tên in hoa tự động trên giấy.</p><form id="fxf">${field('name', 'Họ tên', r.changes.name ?? r.cur_name, { required: true, max: 160 })}${field('org', 'Chức vụ, đơn vị', r.changes.org ?? r.cur_org, { max: 200 })}${field('reply', 'Ghi chú (không bắt buộc)', '', { max: 300 })}<p class="hint">Cần sửa số tiền, ngày, dự án? Mở giấy ở mục Giấy chứng nhận để sửa; mọi thay đổi đều được ghi lại.</p><p class="err" hidden></p><div class="modal-acts"><button type="button" class="btn ghost" onclick="this.closest('.modal').hidden=true">Để sau</button><button class="btn">Duyệt và cập nhật giấy</button></div></form>`);
      $('#fxf', m).addEventListener('submit', async e => {
        e.preventDefault(); const f = e.target.elements;
        try { await api('/api/admin/cert-requests', { action: 'approve', id: r.id, name: f.name.value, org: f.org.value, reply: f.reply.value }); modal.close(); toast('Đã cập nhật giấy ' + r.code); route(); }
        catch (err) { const p = $('.err', m); p.textContent = err.message; p.hidden = false; }
      });
    });
    $$('[data-fno]', main).forEach(b => b.onclick = async () => {
      const reply = prompt('Lý do từ chối (không bắt buộc):', '');
      if (reply === null) return;
      try { await api('/api/admin/cert-requests', { action: 'reject', id: b.dataset.fno, reply }); toast('Đã từ chối'); route(); } catch (x) { fail(x); }
    });
  }

  // ---------- Duyệt ủng hộ (thủ công, không cần sao kê) ----------
  const DST = { pending: ['Chờ duyệt', 'warn'], paid: ['Đã duyệt', 'ok'], cancelled: ['Đã hủy', 'mute'] };
  async function approveView(main, arg) {
    await loadCampaigns();
    await getSettings().catch(() => null);
    const [view, q = ''] = String(arg || 'pending').split('?q=');
    const d = await api('/api/admin/transactions?view=donations' + (view === 'all' ? '' : view === 'items' ? '&status=pending&kind=items' : '&status=' + view) + (q ? '&q=' + encodeURIComponent(q) : ''));
    const cnt = d.counts || {};
    const tabs = [['pending', `Chờ duyệt (${cnt.pending || 0})`], ['items', 'Hiện vật chờ nhận'], ['paid', `Đã duyệt (${cnt.paid || 0})`], ['cancelled', `Đã hủy (${cnt.cancelled || 0})`], ['all', 'Tất cả']];
    main.innerHTML = top('Duyệt ủng hộ', 'Mở app ngân hàng, thấy tiền đã về đúng nội dung chuyển khoản thì bấm <b>Duyệt</b>: hệ thống cấp Giấy chứng nhận ngay, người ủng hộ tra cứu được. Lượt nào không thấy tiền thì bấm <b>Hủy</b>. <b>Hiện vật</b>: khi nhận kiện hàng (mã HV…), kiểm đếm rồi bấm <b>Đã nhận hiện vật</b> để cấp Giấy xác nhận ủng hộ hiện vật.') +
      `<div class="filters">${tabs.map(([k, l]) => `<a class="btn sm ${k === view ? '' : 'ghost'}" href="#duyet/${k}">${l}</a>`).join('')}<form id="dq" class="row" style="margin-left:auto"><input name="q" value="${esc(q)}" placeholder="Tìm tên, SĐT, nội dung CK"><button class="btn sm ghost">Tìm</button></form></div>` +
      `<div class="card tbl"><table><thead><tr><th>Lúc đăng ký</th><th>Người ủng hộ</th><th>Dự án</th><th>Số tiền / Hiện vật</th><th>Nội dung CK / Gửi hàng</th><th>Trạng thái</th><th>Giấy xác nhận tài trợ</th></tr></thead><tbody>${d.items.map(x => x.kind === 'items' ? itemRow(x) : `<tr><td>${dmy(x.created_at)}${x.reported_at ? '<span class="tag ok" style="display:block;margin-top:4px">Đã báo chuyển tiền</span>' : ''}</td><td><b>${esc(x.name)}</b><span class="sub">${esc(DT[x.donor_type] || x.donor_type || '')}${x.position ? ' · ' + esc(x.position) : ''}</span><span class="sub">${esc(x.phone)} ${esc(x.email)}</span>${x.tax_code ? `<span class="sub">MST ${esc(x.tax_code)} · ${esc(x.address)}</span>` : ''}${x.message ? `<span class="sub">“${esc(x.message)}”</span>` : ''}</td><td>${esc(x.campaign || '')}</td><td><b>${vnd(x.amount)}</b>${x.paid_amount && x.paid_amount !== x.amount ? `<span class="sub">Thực nhận ${vnd(x.paid_amount)}</span>` : ''}</td><td><code>${esc(x.memo)}</code></td><td><span class="tag ${(DST[x.status] || [])[1] || 'mute'}">${(DST[x.status] || [x.status])[0]}</span>${x.cert_code ? `<br><a href="${esc(x.cert_url)}" target="_blank"><code>${esc(x.cert_code)}</code></a>` : ''}${canEdit() && x.status === 'pending' ? `<div class="row" style="margin-top:6px"><button class="btn sm" data-ok="${x.id}">Duyệt</button><button class="btn sm ghost" data-cancel="${x.id}">Hủy</button></div>` : ''}${canEdit() && x.status === 'cancelled' ? `<br><button class="btn sm link" data-restore="${x.id}">Khôi phục</button>` : ''}${canEdit() && (!x.cert_id || isSuper()) ? `<br><button class="btn sm link danger-link" data-deld="${x.id}">Xóa</button>` : ''}</td><td>${x.wants_confirm ? (x.confirm_file ? `<span class="tag ok">Đã cấp</span> <a href="${esc(x.confirm_file)}" target="_blank">Xem</a>` : '<span class="tag warn">Chờ cấp</span>') + (canEdit() ? `<div class="upl" style="margin-top:6px"><input type="hidden" value="${esc(x.confirm_file || '')}" data-gxn="${x.id}"><button type="button" class="btn ghost sm" data-upload="gxn${x.id}" data-folder="confirm">Tải GXN lên</button></div>` : '') : '—'}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Không có lượt ủng hộ nào.</td></tr>'}</tbody></table></div>`;
    $('#dq').addEventListener('submit', e => { e.preventDefault(); location.hash = `duyet/${view}?q=` + encodeURIComponent(e.target.elements.q.value.trim()); });
    $$('[data-ok]', main).forEach(b => b.onclick = () => approveDonation(d.items.find(x => String(x.id) === b.dataset.ok)));
    $$('[data-recv]', main).forEach(b => b.onclick = () => receiveItems(d.items.find(x => String(x.id) === b.dataset.recv)));
    $$('[data-cancel]', main).forEach(b => b.onclick = async () => { if (!confirm('Hủy lượt ủng hộ này (không thấy tiền về)?')) return; try { await api('/api/admin/transactions', { action: 'cancelDonation', donation: b.dataset.cancel }); toast('Đã hủy'); route(); } catch (x) { fail(x); } });
    $$('[data-deld]', main).forEach(b => b.onclick = async () => { const x = d.items.find(y => String(y.id) === b.dataset.deld); if (!confirm(`Xóa hẳn lượt ủng hộ của ${x.name} (${vnd(x.amount)})?` + (x.cert_code ? `\n\nGiấy chứng nhận ${x.cert_code} cũng bị xóa và sẽ báo "không xác thực được".` : '') + '\n\nKhông hoàn tác được.')) return; try { await api('/api/admin/transactions', { action: 'deleteDonation', donation: x.id }); toast('Đã xóa'); route(); } catch (e) { fail(e); } });
    $$('[data-restore]', main).forEach(b => b.onclick = async () => { try { await api('/api/admin/transactions', { action: 'restoreDonation', donation: b.dataset.restore }); route(); } catch (x) { fail(x); } });
    $$('[data-gxn]', main).forEach(inp => inp.addEventListener('change', async () => { try { await api('/api/admin/transactions', { action: 'confirm', donation: inp.dataset.gxn, file: inp.value }); toast('Đã gắn Giấy xác nhận tài trợ'); route(); } catch (x) { fail(x); } }));
  }
  // ---------- Quyên góp hiện vật ----------
  const jsonArr = s => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const itemsLine = list => list.map(i => `${i.qty ? Number(i.qty).toLocaleString('vi-VN') + ' ' + esc(i.unit) : ''} ${esc(i.name)}${i.note ? ` <i class="sub" style="display:inline">(${esc(i.note)})</i>` : ''}`).join('<br>');
  const OFFICE = id => (settingsCache?.donate?.itemOffices || []).find(o => o.id === id)?.label || id;
  const itemRow = x => {
    const items = jsonArr(x.items), recv = jsonArr(x.received_items), photos = jsonArr(x.photos);
    const ship = x.ship_method === 'direct' ? `<b>Mang trực tiếp</b> đến ${esc(OFFICE(x.office))}${x.ship_date ? ' · ' + dmy(x.ship_date) : ''}`
      : `<b>Gửi đến ${esc(OFFICE(x.office))}</b>${x.carrier || x.tracking ? `<span class="sub">${esc(x.carrier)} · mã <code>${esc(x.tracking)}</code>${x.ship_date ? ' · gửi ' + dmy(x.ship_date) : ''}</span>` : '<span class="tag warn" style="display:block;margin-top:4px">Chưa khai bưu gửi</span>'}`;
    const pics = photos.length ? `<div class="row" style="margin-top:6px;flex-wrap:wrap">${photos.map(k => `<a href="/media/${esc(k)}" target="_blank"><img src="/media/${esc(k)}" alt="Ảnh bưu gửi" style="width:64px;height:64px;object-fit:cover;border-radius:6px"></a>`).join('')}</div>` : '';
    return `<tr><td>${dmy(x.created_at)}<span class="tag" style="display:block;margin-top:4px">Hiện vật</span></td><td><b>${esc(x.name)}</b><span class="sub">${esc(DT[x.donor_type] || x.donor_type || '')}${x.position ? ' · ' + esc(x.position) : ''}</span><span class="sub">${esc(x.phone)} ${esc(x.email)}</span><span class="sub">Địa chỉ: ${esc(x.address)}</span>${x.tax_code ? `<span class="sub">MST ${esc(x.tax_code)}</span>` : ''}${x.message ? `<span class="sub">“${esc(x.message)}”</span>` : ''}</td><td>${esc(x.campaign || '')}</td><td>${itemsLine(recv.length ? recv : items)}${recv.length ? '<span class="sub">(thực nhận)</span>' : ''}${x.est_value ? `<span class="sub">Ước tính ${vnd(x.est_value)}</span>` : ''}${x.received_note ? `<span class="sub">${esc(x.received_note)}</span>` : ''}</td><td><code>${esc(x.memo)}</code><div style="margin-top:4px">${ship}</div>${pics}</td><td><span class="tag ${x.status === 'paid' ? 'ok' : x.status === 'pending' ? 'warn' : 'mute'}">${{ paid: 'Đã nhận hàng', pending: 'Chờ nhận hàng', cancelled: 'Đã hủy' }[x.status] || x.status}</span>${x.cert_code ? `<br><a href="${esc(x.cert_url)}" target="_blank"><code>${esc(x.cert_code)}</code></a>` : ''}${canEdit() && x.status === 'pending' ? `<div class="row" style="margin-top:6px"><button class="btn sm" data-recv="${x.id}">Đã nhận hiện vật</button><button class="btn sm ghost" data-cancel="${x.id}">Hủy</button></div>` : ''}${canEdit() && x.status === 'cancelled' ? `<br><button class="btn sm link" data-restore="${x.id}">Khôi phục</button>` : ''}${canEdit() && (!x.cert_id || isSuper()) ? `<br><button class="btn sm link danger-link" data-deld="${x.id}">Xóa</button>` : ''}</td><td>${x.wants_confirm ? (x.confirm_file ? `<span class="tag ok">Đã cấp</span> <a href="${esc(x.confirm_file)}" target="_blank">Xem</a>` : '<span class="tag warn">Chờ cấp</span>') + (canEdit() ? `<div class="upl" style="margin-top:6px"><input type="hidden" value="${esc(x.confirm_file || '')}" data-gxn="${x.id}"><button type="button" class="btn ghost sm" data-upload="gxn${x.id}" data-folder="confirm">Tải GXN lên</button></div>` : '') : '—'}</td></tr>`;
  };
  async function receiveItems(x) {
    tplMeta = await api('/api/admin/templates');
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const opts = campaigns.map(c => [c.id, c.title]);
    const lines = jsonArr(x.items).map(i => [i.name, i.qty || '', i.unit, i.note || ''].join(' | ')).join('\n');
    const m = modal.open(`<h2>Nhận hiện vật ${esc(x.memo)}</h2><p class="hint">Mở kiện, <b>kiểm đếm thực tế</b> rồi sửa số lượng bên dưới cho đúng (bỏ dòng hiện vật không nhận). Giấy xác nhận ghi đúng số đã nhận.</p><form id="rvf">${field('name', 'Họ tên / đơn vị in trên Giấy xác nhận *', x.name, { required: true, max: 160 })}${field('campaign', 'Dự án', x.campaign_id, { options: opts })}${field('template_id','Mẫu hiện vật','auto',{options:tplOptions(x.campaign_id,'items')})}${field('items', 'Hiện vật thực nhận (mỗi dòng: Tên | số lượng | đơn vị | ghi chú)', lines, { type: 'textarea', rows: 5, required: true })}<div class="fg">${field('date', 'Ngày nhận', today, { type: 'date' })}${field('note', 'Ghi chú tình trạng (nội bộ)', '', { ph: 'VD: 3 cuốn rách bìa, đã loại' })}</div><p class="err" hidden></p><div class="modal-acts"><button type="button" class="btn ghost" onclick="this.closest('.modal').hidden=true">Để sau</button><button class="btn">Đã nhận, cấp Giấy xác nhận</button></div></form>`);
    const fields = $('#rvf',m).elements;
    fields.campaign.onchange = () => refreshOptions(fields.template_id, fields.campaign.value, 'items');
    $('#rvf', m).addEventListener('submit', async e => {
      e.preventDefault(); const f = e.target.elements, btn = e.submitter; if (btn) btn.disabled = true;
      const items = f.items.value.split(/\r?\n/).map(l => l.split('|').map(s => s.trim())).filter(p => p[0]).map(([name, qty, unit, note]) => ({ name, qty: Number(String(qty || '').replace(/\D/g, '')) || 0, unit: unit || 'cái', note: note || '' }));
      try { const r = await api('/api/admin/transactions', { action: 'receiveItems', donation: x.id, name: f.name.value, campaign: f.campaign.value, template_id: f.template_id.value, items, date: f.date.value, note: f.note.value }); modal.close(); toast('Đã cấp ' + r.code); route(); }
      catch (err) { const p = $('.err', m); p.textContent = err.message; p.hidden = false; if (btn) btn.disabled = false; }
    });
  }
  function approveDonation(x) {
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const opts = campaigns.filter(c => !c.external_url).map(c => [c.id, c.title]);
    const m = modal.open(`<h2>Duyệt lượt ủng hộ</h2><p class="hint">Nội dung chuyển khoản: <code>${esc(x.memo)}</code> · Đăng ký <b>${vnd(x.amount)}</b>. Kiểm tra trên app ngân hàng rồi nhập <b>số tiền thực nhận</b>.</p><form id="apf">${field('name', 'Họ tên in trên Giấy chứng nhận *', x.name, { required: true, max: 160 })}${field('campaign', 'Dự án', x.campaign_id, { options: opts })}<div class="fg">${field('amount', 'Số tiền thực nhận (VNĐ) *', x.amount, { required: true })}${field('date', 'Ngày nhận', today, { type: 'date' })}</div><p class="err" hidden></p><div class="modal-acts"><button type="button" class="btn ghost" onclick="this.closest('.modal').hidden=true">Để sau</button><button class="btn">Duyệt và cấp GCN</button></div></form>`);
    $('#apf', m).addEventListener('submit', async e => {
      e.preventDefault(); const f = e.target.elements, btn = e.submitter; if (btn) btn.disabled = true;
      try { const r = await api('/api/admin/transactions', { action: 'approve', donation: x.id, name: f.name.value, campaign: f.campaign.value, amount: f.amount.value, date: f.date.value }); modal.close(); toast('Đã cấp ' + r.code); route(); }
      catch (err) { const p = $('.err', m); p.textContent = err.message; p.hidden = false; if (btn) btn.disabled = false; }
    });
  }

  // ---------- Giao dịch ----------
  const TXS = { unmatched: ['Chưa nhận diện', 'warn'], matched: ['Đã cấp GCN', 'ok'], ignored: ['Bỏ qua', 'mute'], other: ['Không thuộc dự án', 'mute'] };
  async function txView(main, arg) {
    await loadCampaigns();
    const view = arg || 'unmatched';
    const isDon = view === 'donations';
    const d = await api('/api/admin/transactions?' + (isDon ? 'view=donations' : view === 'all' ? '' : 'status=' + view));
    const sync = d.sync?.at ? `Lần đồng bộ gần nhất: ${new Date(d.sync.at).toLocaleString('vi-VN')} — ${d.sync.ok ? `đọc ${d.sync.count} giao dịch, ${d.sync.added || 0} mới, cấp ${d.sync.matched || 0} GCN` : 'lỗi: ' + esc(d.sync.error || '')}` : 'Chưa đồng bộ lần nào.';
    const tabs = [['unmatched', 'Chưa nhận diện'], ['matched', 'Đã cấp GCN'], ['all', 'Tất cả giao dịch dự án'], ['other', 'Không thuộc dự án']];
    main.innerHTML = top('Sao kê (không bắt buộc)', 'Chỉ dùng khi có nguồn dữ liệu sao kê. Bình thường bạn duyệt từng lượt ở mục <a href="#duyet">Duyệt ủng hộ</a>.', canEdit() ? '<button class="btn accent" id="syncB">Đồng bộ sao kê ngay</button><button class="btn ghost" id="pasteB">Dán sao kê</button>' : '') +
      `<div class="card"><p style="margin:0">${sync}</p>${d.syncUrl ? '' : '<p class="sub">Chưa cấu hình địa chỉ dữ liệu sao kê (Cài đặt → Đối soát sao kê). Có thể dán sao kê tay.</p>'}</div><div class="filters">${tabs.map(([k, l]) => `<a class="btn sm ${k === view ? '' : 'ghost'}" href="#giao-dich/${k}">${l}</a>`).join('')}</div><div class="card tbl">${isDon ? donTable(d.items) : txTable(d.items)}</div>`;
    $('#syncB')?.addEventListener('click', async e => { e.target.disabled = true; try { const r = await api('/api/admin/transactions', { action: 'sync' }); toast(`Đọc ${r.count} giao dịch, ${r.added} mới, cấp ${r.matched} GCN`); route(); } catch (x) { fail(x); e.target.disabled = false; } });
    $('#pasteB')?.addEventListener('click', () => {
      const m = modal.open(`<h2>Dán sao kê</h2><div class="hint"><p>Mỗi dòng: <code>ngày | số tiền | nội dung</code> (dán từ Excel cũng được), hoặc chép nguyên trang sao kê của ngân hàng/Thiện Nguyện. Giao dịch đã ghi trước đó tự bỏ qua.</p></div><form id="pf">${field('text', 'Sao kê', '', { type: 'textarea', rows: 12, required: true })}<div class="modal-acts"><button class="btn">Đối soát</button></div></form>`, true);
      $('#pf', m).addEventListener('submit', async e => { e.preventDefault(); try { const r = await api('/api/admin/transactions', { action: 'paste', text: e.target.elements.text.value }); modal.close(); toast(`Đọc ${r.read} dòng, ${r.added} mới, cấp ${r.matched} GCN, ${r.unmatched} chưa nhận diện`); route(); } catch (x) { fail(x); } });
    });
    $$('[data-assign]', main).forEach(b => b.onclick = () => assignTx(d.items.find(t => t.id === b.dataset.assign)));
    $$('[data-ign]', main).forEach(b => b.onclick = async () => { try { await api('/api/admin/transactions', { action: b.dataset.act, id: b.dataset.ign }); route(); } catch (x) { fail(x); } });
    $$('[data-gxn]', main).forEach(inp => inp.addEventListener('change', async () => { try { await api('/api/admin/transactions', { action: 'confirm', donation: inp.dataset.gxn, file: inp.value }); toast('Đã gắn Giấy xác nhận tài trợ'); route(); } catch (x) { fail(x); } }));
    $$('[data-cancel]', main).forEach(b => b.onclick = async () => { try { await api('/api/admin/transactions', { action: 'cancelDonation', donation: b.dataset.cancel }); route(); } catch (x) { fail(x); } });
  }
  const txTable = items => `<table><thead><tr><th>Ngày</th><th>Số tiền</th><th>Nội dung chuyển khoản</th><th>Dự án</th><th>Trạng thái</th><th></th></tr></thead><tbody>${items.map(t => `<tr><td>${dmy(t.tx_date)}</td><td><b>${vnd(t.amount)}</b></td><td>${esc(t.description)}</td><td>${esc(t.campaign || '—')}</td><td><span class="tag ${TXS[t.status]?.[1]}">${TXS[t.status]?.[0] || t.status}</span>${t.cert_code ? `<br><a href="${esc(t.cert_url)}" target="_blank"><code>${esc(t.cert_code)}</code></a>` : ''}</td><td class="acts">${canEdit() && !t.cert_id ? `<button class="btn sm" data-assign="${esc(t.id)}">Cấp GCN</button> <button class="btn sm link" data-ign="${esc(t.id)}" data-act="${t.status === 'ignored' ? 'unignore' : 'ignore'}">${t.status === 'ignored' ? 'Bỏ đánh dấu' : 'Bỏ qua'}</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Không có giao dịch.</td></tr>'}</tbody></table>`;
  const DT = { 'ca-nhan': 'Cá nhân', 'to-chuc': 'Tổ chức', 'doanh-nghiep': 'Doanh nghiệp', nhom: 'Nhóm', fandom: 'Fandom' };
  const donTable = items => `<table><thead><tr><th>Lúc đăng ký</th><th>Người ủng hộ</th><th>Dự án</th><th>Số tiền</th><th>Nội dung CK</th><th>Trạng thái</th><th>Giấy xác nhận tài trợ</th></tr></thead><tbody>${items.map(d => `<tr><td>${dmy(d.created_at)}</td><td><b>${esc(d.name)}</b><span class="sub">${esc(DT[d.donor_type] || d.donor_type || '')}${d.position ? ' · ' + esc(d.position) : ''}</span><span class="sub">${esc(d.phone)} ${esc(d.email)}</span>${d.tax_code ? `<span class="sub">MST ${esc(d.tax_code)} · ${esc(d.address)}</span>` : ''}${d.message ? `<span class="sub">“${esc(d.message)}”</span>` : ''}</td><td>${esc(d.campaign || '')}</td><td>${vnd(d.amount)}${d.paid_amount ? `<span class="sub">Đã nhận ${vnd(d.paid_amount)}</span>` : ''}</td><td><code>${esc(d.memo)}</code></td><td><span class="tag ${d.status === 'paid' ? 'ok' : d.status === 'pending' ? 'warn' : 'mute'}">${{ paid: 'Đã nhận', pending: 'Chờ tiền', cancelled: 'Đã hủy' }[d.status] || d.status}</span>${d.reported_at && d.status === 'pending' ? '<span class="sub">Báo đã chuyển</span>' : ''}${d.cert_code ? `<br><a href="${esc(d.cert_url)}" target="_blank"><code>${esc(d.cert_code)}</code></a>` : ''}${d.status === 'pending' && canEdit() ? `<br><button class="btn sm link" data-cancel="${d.id}">Hủy</button>` : ''}</td><td>${d.wants_confirm ? (d.confirm_file ? `<span class="tag ok">Đã cấp</span> <a href="${esc(d.confirm_file)}" target="_blank">Xem</a>` : '<span class="tag warn">Chờ cấp</span>') + (canEdit() ? `<div class="upl" style="margin-top:6px"><input type="hidden" value="${esc(d.confirm_file || '')}" data-gxn="${d.id}"><button type="button" class="btn ghost sm" data-upload="gxn${d.id}" data-folder="confirm">Tải GXN lên</button></div>` : '') : '—'}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Chưa có đăng ký.</td></tr>'}</tbody></table>`;
  function assignTx(t) {
    const m = modal.open(`<h2>Cấp GCN cho giao dịch</h2><p class="hint">${dmy(t.tx_date)} · <b>${vnd(t.amount)}</b><br>${esc(t.description)}</p><form id="af">${field('campaign', 'Dự án', t.campaign_id || '', { options: campaigns.map(c => [c.id, c.title]) })}${field('name', 'Họ và tên *', '', { required: true })}<div class="fg">${field('phone', 'Số điện thoại', (t.description.match(/(?:\+?84|0)\d{9}/) || [''])[0])}${field('org', 'Chức vụ, đơn vị', '')}</div><p class="err" hidden></p><div class="modal-acts"><button class="btn">Cấp giấy</button></div></form>`);
    $('#af', m).addEventListener('submit', async e => {
      e.preventDefault();
      try { const r = await api('/api/admin/transactions', { action: 'assign', id: t.id, ...formData(e.target) }); modal.close(); toast('Đã cấp ' + r.code); route(); }
      catch (x) { const er = $('.err', m); er.textContent = x.message; er.hidden = false; }
    });
  }

  // ---------- Nhập dữ liệu cũ ----------
  function importView(main) {
    main.innerHTML = top('Nhập dữ liệu cũ', 'Chuyển dữ liệu từ Google Sheets của hệ thống Apps Script cũ sang cổng mới. Mã giấy cũ (VD: FT26…, GCN_1) được giữ nguyên và có thêm mã xác thực chống giả.') +
      `<div class="card"><form id="imf"><div class="hint"><p>1. Mở Google Sheets → <b>Chia sẻ</b> → “Bất kỳ ai có đường liên kết” → <b>Người xem</b>. <b>Nhập xong hãy tắt chia sẻ ngay</b> (về “Bị hạn chế”), vì sheet chứa họ tên, số điện thoại, số tiền.</p><p>2. Nhập bảng <b>KEUGOI</b> trước (tạo dự án), rồi bảng <b>GCN</b> (giấy chứng nhận). Chiến dịch chưa có sẽ tự tạo thành dự án “Đã kết thúc”.</p><p>3. Bấm <b>Xem trước</b> để kiểm tra, rồi <b>Ghi vào hệ thống</b>. Mã đã có sẽ bỏ qua (trừ khi chọn ghi đè), nên nhập lại nhiều lần vẫn an toàn.</p></div><div class="fg">${field('type', 'Loại dữ liệu', 'certificates', { options: [['certificates', 'Giấy chứng nhận (bảng GCN)'], ['campaigns', 'Dự án kêu gọi (bảng KEUGOI)']] })}${field('sheet', 'Tên trang tính (tab)', 'GCN')}</div>${field('sheetUrl', 'Đường dẫn Google Sheets', SHEET)}${field('csv', 'Hoặc dán nội dung CSV/TSV (có hàng tiêu đề)', '', { type: 'textarea', rows: 4 })}${check('overwrite', 'Ghi đè giấy đã có cùng mã', false)}<div class="row"><button class="btn ghost" name="go" value="preview">Xem trước</button><button class="btn accent" type="button" id="commitB" disabled>Ghi vào hệ thống</button></div><div class="prog" hidden><span></span></div></form><div id="impOut"></div></div>`;
    const form = $('#imf'), out = $('#impOut');
    let items = null;
    form.elements.type.onchange = e => { form.elements.sheet.value = e.target.value === 'campaigns' ? 'KEUGOI' : 'GCN'; items = null; $('#commitB').disabled = true; };
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const v = formData(form);
      out.innerHTML = '<p class="empty">Đang đọc…</p>';
      try {
        const d = await api('/api/admin/import', { action: 'preview', type: v.type, sheetUrl: v.csv ? '' : v.sheetUrl, sheet: v.sheet, csv: v.csv });
        items = d.items || null;
        $('#commitB').disabled = false;
        out.innerHTML = `<p><b>Sẽ ghi ${d.total} giấy.</b> Hiển thị ${d.preview.length} dòng đầu.</p>${d.invalidCodes?.length ? `<p class="err">Mã không hợp lệ (sẽ bỏ qua): ${d.invalidCodes.map(esc).join(', ')}</p>` : ''}${d.duplicates?.length ? `<div class="hint"><p><b>${d.duplicates.length} dòng nhập trùng</b> (cùng mã, họ tên, SĐT) sẽ được bỏ qua, không cấp giấy thứ hai:</p><p>${d.duplicates.slice(0, 30).map(esc).join('<br>')}</p></div>` : ''}${d.shared?.length ? `<div class="hint"><p><b>Mã dùng chung cho nhiều người</b> (VD: số quyết định). Người đầu giữ mã gốc, người sau thêm đuôi -2, -3…; tra cứu mã gốc vẫn ra cả nhóm:</p><p>${d.shared.slice(0, 30).map(esc).join('<br>')}</p></div>` : ''}<div class="tbl"><table><thead><tr>${Object.keys(d.preview[0] || {}).map(k => `<th>${esc(k)}</th>`).join('')}</tr></thead><tbody>${d.preview.map(r => `<tr>${Object.values(r).map(x => `<td>${esc(x ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
      } catch (x) { out.innerHTML = `<p class="err">${esc(x.message)}</p>`; }
    });
    $('#commitB').addEventListener('click', async e => {
      const v = formData(form);
      if (!confirm('Ghi dữ liệu vào hệ thống?')) return;
      e.target.disabled = true;
      const bar = $('.prog', form); bar.hidden = false;
      try {
        if (v.type === 'campaigns') {
          const r = await api('/api/admin/import', { action: 'commit', type: 'campaigns', sheetUrl: v.csv ? '' : v.sheetUrl, sheet: v.sheet, csv: v.csv });
          out.innerHTML = `<p><b>Đã thêm ${r.added} dự án</b>, bỏ qua ${r.skipped} dự án trùng tên. <a href="#du-an">Xem dự án →</a></p>`;
        } else {
          let written = 0, skipped = 0, newC = 0, errors = [];
          for (let i = 0; i < items.length; i += 300) {
            const r = await api('/api/admin/import', { action: 'commit', type: 'certificates', items: items.slice(i, i + 300), overwrite: v.overwrite });
            written += r.written; skipped += r.skipped; newC += r.newCampaigns; errors = errors.concat(r.errors);
            $('span', bar).style.width = Math.min(100, (i + 300) / items.length * 100) + '%';
          }
          out.innerHTML = `<p><b>Đã ghi ${written} giấy</b>, bỏ qua ${skipped} mã đã có, tạo ${newC} dự án mới.</p>${errors.length ? `<p class="err">${errors.slice(0, 30).map(esc).join('<br>')}</p>` : ''}<p><a href="#giay">Xem giấy chứng nhận →</a></p>`;
        }
        toast('Đã nhập dữ liệu');
      } catch (x) { fail(x); } finally { bar.hidden = true; }
    });
  }

  // ---------- Cài đặt ----------
  async function settingsView(main) {
    const d = await api('/api/admin/settings');
    const s = d.settings; settingsCache = s;
    const envRow = (k, need, desc) => `<tr><td><code>${k}</code></td><td>${d.env[k] ? '<span class="tag ok">Đã có</span>' : `<span class="tag ${need ? 'bad' : 'mute'}">Chưa có</span>`}</td><td>${desc}</td></tr>`;
    const lines = a => (a || []).join('\n');
    main.innerHTML = top('Cài đặt', 'Mọi nội dung hiển thị trên cổng. Lưu xong có hiệu lực ngay, không cần sửa mã.') +
      `<form id="sf"><div class="card"><h2>Thông tin cổng</h2>${field('site.title', 'Tên cổng', s.site.title)}<div class="fg">${field('site.shortTitle', 'Tên ngắn (đầu trang)', s.site.shortTitle)}${field('site.kicker', 'Dòng nhỏ phía trên tiêu đề', s.site.kicker)}</div>${field('site.operator', 'Đơn vị vận hành', s.site.operator)}${field('site.owner', 'Đơn vị chủ quản', s.site.owner)}${field('site.intro', 'Giới thiệu', s.site.intro, { type: 'textarea', rows: 3 })}${field('site.support', 'Dòng hỗ trợ', s.site.support)}${field('site.url', 'Địa chỉ chính thức (dùng trong QR)', s.site.url)}${field('site.aboutUrl', 'Trang giới thiệu Fly To Sky (nút “Xem thêm về Fly To Sky”)', s.site.aboutUrl)}</div>
      <div class="card"><h2>Bản tin trang chủ</h2><p class="hint">Trang chủ hiện các bài mới nhất từ RSS (mặc định Bền vững 360°). Mỗi đường dẫn có gắn mã theo dõi <code>utm_source=certificates.flytoskycharity.vn</code> để bên Bền vững 360° thấy lượt đọc đến từ cổng này. Tự cập nhật mỗi 30 phút.</p>${check('news.enabled', 'Hiện bản tin ở trang chủ', s.news.enabled)}<div class="fg">${field('news.title', 'Tiêu đề', s.news.title)}${field('news.count', 'Số bài', s.news.count, { type: 'number' })}</div>${field('news.lead', 'Mô tả', s.news.lead)}<div class="fg">${field('news.rss', 'Địa chỉ RSS', s.news.rss)}${field('news.site', 'Trang “Xem tất cả bản tin”', s.news.site)}</div></div>
      <div class="card"><h2>Giấy chứng nhận</h2><div class="fg">${field('cert.prefix', 'Tiền tố mã giấy mặc định', s.cert.prefix)}${field('cert.programText', 'Chữ ghi nhận khi không có số tiền', s.cert.programText)}</div><div class="fg">${field('cert.signerName', 'Người ký', s.cert.signerName)}${field('cert.signerTitle', 'Chức danh người ký', s.cert.signerTitle)}</div><div class="fg">${upload('cert.signature', 'Ảnh chữ ký (PNG nền trong)', s.cert.signature, 'signs')}${upload('cert.stamp', 'Ảnh con dấu (PNG nền trong)', s.cert.stamp, 'signs')}</div>${check('cert.maskPhone', 'Che bớt số điện thoại trên giấy và trang xác thực', s.cert.maskPhone)}${field('cert.signerMatch', 'Người ký hợp lệ trên PDF ký số (tên đơn vị hoặc MST, tách bằng |)', s.cert.signerMatch, { help: 'PDF ký số có người ký khác các tên này sẽ bị cảnh báo khi tra cứu, kiểm tra.' })}</div>
      <div class="card"><h2>Tài khoản nhận ủng hộ</h2><div class="fg">${field('bank.name', 'Ngân hàng', s.bank.name)}${field('bank.bin', 'Mã BIN ngân hàng (VietQR)', s.bank.bin, { help: 'MB Bank: 970422' })}${field('bank.account', 'Số tài khoản', s.bank.account)}</div>${field('bank.holder', 'Chủ tài khoản', s.bank.holder)}<div class="fg">${field('donate.minAmount', 'Số tiền tối thiểu', s.donate.minAmount, { type: 'number' })}${field('donate.anonymousName', 'Tên khi chưa có thông tin', s.donate.anonymousName)}</div>${field('donate.amounts', 'Các mức gợi ý (mỗi dòng một số)', lines(s.donate.amounts), { type: 'textarea', rows: 3 })}${field('donate.title', 'Tiêu đề trang Quyên góp', s.donate.title)}${field('donate.lead', 'Mô tả trang Quyên góp', s.donate.lead, { type: 'textarea', rows: 2 })}${field('donate.benefits', 'Quyền lợi chung (mỗi dòng: mức tối thiểu | nội dung; 0 = mọi mức)', lines(s.donate.benefits), { type: 'textarea', rows: 4 })}<div class="fg">${field('donate.confirmMin', 'Mức được yêu cầu Giấy xác nhận tài trợ', s.donate.confirmMin, { type: 'number' })}${field('donate.confirmLabel', 'Chữ ô yêu cầu Giấy xác nhận', s.donate.confirmLabel)}</div>${field('donate.businessNote', 'Lưu ý cho doanh nghiệp, tổ chức', s.donate.businessNote, { type: 'textarea', rows: 2 })}${field('donate.note', 'Ghi chú dưới mã QR', s.donate.note, { type: 'textarea', rows: 2 })}${field('donate.paidNote', 'Lời nhắn sau khi bấm “Tôi đã chuyển tiền”', s.donate.paidNote, { type: 'textarea', rows: 2 })}</div>
      <div class="card"><h2>Quyên góp hiện vật</h2><p class="hint">Bật cho từng dự án ở mục Dự án → Sửa → “Nhận quyên góp hiện vật”.</p>${field('donate.itemsTitle', 'Tiêu đề trang', s.donate.itemsTitle)}${field('donate.itemsLead', 'Giới thiệu', s.donate.itemsLead, { type: 'textarea', rows: 2 })}${field('donate.itemsNote', 'Lưu ý gửi hàng (phí vận chuyển, COD…)', s.donate.itemsNote, { type: 'textarea', rows: 2 })}${field('donate.itemsPaidNote', 'Lời cảm ơn sau khi đăng ký', s.donate.itemsPaidNote, { type: 'textarea', rows: 2 })}${field('donate.itemOffices', 'Văn phòng nhận hiện vật (mỗi dòng: mã | Tên | Địa chỉ | Người nhận | SĐT)', (s.donate.itemOffices || []).map(o => [o.id, o.label, o.address, o.receiver, o.phone].join(' | ')).join('\n'), { type: 'textarea', rows: 3, help: 'Mã viết liền không dấu, VD: <code>ha-noi</code>. Người gửi chỉ chọn được các văn phòng này.' })}${field('donate.carriers', 'Đơn vị vận chuyển gợi ý (mỗi dòng một tên)', lines(s.donate.carriers), { type: 'textarea', rows: 4 })}</div>
      <div class="card"><h2>Đối soát sao kê</h2><div class="hint"><p>Dùng cùng địa chỉ dữ liệu sao kê JSON với Khuyendoc (Admin Khuyendoc → Quyên góp → Đồng bộ sao kê). Có thể dùng {account}, {from}, {to}, {fromIso}, {toIso}.</p><p>Để đối soát định kỳ, dùng dịch vụ hẹn giờ (VD: cron-job.org) gọi <code>${esc(location.origin)}/api/bank-sync?key=SYNC_KEY</code> mỗi 5–10 phút.</p></div>${check('sync.enabled', 'Bật tự đối soát (khi có người tra cứu hoặc chờ thanh toán)', s.sync.enabled)}${field('sync.url', 'Địa chỉ dữ liệu sao kê (JSON)', s.sync.url)}<div class="fg">${field('sync.lookbackDays', 'Số ngày đọc lại', s.sync.lookbackDays, { type: 'number' })}${field('sync.startDate', 'Chỉ cấp GCN cho giao dịch từ ngày', s.sync.startDate, { type: 'date' })}</div><button type="button" class="btn ghost sm" id="testSync">Thử đọc sao kê</button><span id="testOut" class="sub"></span><div class="sect">${field('statement.title', 'Tiêu đề trang Sao kê', s.statement.title)}${field('statement.lead', 'Mô tả', s.statement.lead)}${field('statement.embed', 'Trang sao kê nhúng (https://…)', s.statement.embed)}</div></div>
      <div class="card"><h2>Tra cứu liên thông</h2><p class="hint">Tra cứu một lần trên cả Khuyendoc (GCN, Giấy xác nhận tài trợ) và FTS Workspace (GCN tình nguyện viên). Ba hệ thống cần cùng một biến <code>FEDERATION_KEY</code>.</p>${['khuyendoc', 'workspace'].map(k => `<div class="fg">${check(`sources.${k}.enabled`, 'Bật', s.sources[k].enabled)}${field(`sources.${k}.label`, 'Tên hiển thị', s.sources[k].label)}${field(`sources.${k}.url`, 'Địa chỉ', s.sources[k].url)}</div>`).join('')}</div>
      <div class="card"><h2>Liên hệ & chân trang</h2>${field('contact.phones', 'Số điện thoại (mỗi dòng một số)', lines(s.contact.phones), { type: 'textarea', rows: 2 })}${field('contact.emails', 'Email (mỗi dòng một địa chỉ)', lines(s.contact.emails), { type: 'textarea', rows: 2 })}${field('contact.links', 'Kênh chính thức (mỗi dòng: Tên | https://…)', (s.contact.links || []).map(l => l.label + ' | ' + l.href).join('\n'), { type: 'textarea', rows: 5 })}${field('contact.offices', 'Văn phòng (mỗi dòng: Tên | Địa chỉ)', (s.contact.offices || []).map(l => l.label + ' | ' + l.value).join('\n'), { type: 'textarea', rows: 3 })}${field('contact.legalName', 'Tên pháp nhân', s.contact.legalName)}${field('contact.taxNote', 'Mã số doanh nghiệp', s.contact.taxNote)}${field('contact.about', 'Giới thiệu ngắn', s.contact.about, { type: 'textarea', rows: 2 })}${field('contact.motto', 'Khẩu hiệu', s.contact.motto)}${field('contact.website', 'Website chính', s.contact.website)}</div>
      <div class="card"><h2>Màu sắc</h2><div class="fg">${['primary', 'primaryDark', 'accent', 'paper', 'tint', 'ink'].map(k => field('theme.' + k, { primary: 'Màu chính', primaryDark: 'Màu chính đậm', accent: 'Màu nhấn', paper: 'Nền giấy', tint: 'Nền nhạt', ink: 'Màu chữ' }[k], s.theme[k], { type: 'color' })).join('')}</div><div class="fg">${field('theme.fontHeading', 'Phông tiêu đề (Google Fonts)', s.theme.fontHeading)}${field('theme.fontBody', 'Phông nội dung', s.theme.fontBody)}</div></div>
      <div class="card"><h2>Biến môi trường trên Cloudflare</h2><div class="tbl"><table><tbody>${envRow('DB', 1, 'Cơ sở dữ liệu D1')}${envRow('MEDIA', 1, 'Kho ảnh R2 (nền mẫu, chữ ký, ảnh bìa)')}${envRow('ADMIN_PASSWORD', 1, 'Mật khẩu khôi phục tài khoản admin')}${envRow('ADMIN_SESSION_SECRET', 1, 'Khóa ký phiên đăng nhập')}${envRow('CERT_SECRET', 1, 'Khóa ký mã xác thực GCN — đặt một lần, không đổi')}${envRow('FEDERATION_KEY', 0, 'Khóa tra cứu liên thông')}${envRow('SYNC_KEY', 0, 'Khóa cho dịch vụ hẹn giờ đối soát')}</tbody></table></div></div>
      <p class="err" hidden></p><div class="row" style="position:sticky;bottom:12px"><button class="btn accent">Lưu cài đặt</button></div></form>`;
    const form = $('#sf');
    $('#testSync').onclick = async () => { $('#testOut').textContent = ' Đang đọc…'; try { const r = await api('/api/admin/transactions', { action: 'test', url: form.elements['sync.url'].value }); $('#testOut').textContent = ` Đọc được ${r.count} giao dịch.`; } catch (x) { $('#testOut').textContent = ' ' + x.message; } };
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const v = formData(form), out = JSON.parse(JSON.stringify(s));
      for (const [k, val] of Object.entries(v)) { const p = k.split('.'); let o = out; while (p.length > 1) o = o[p.shift()]; o[p[0]] = val; }
      const split = t => String(t || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      out.contact.phones = split(v['contact.phones']); out.contact.emails = split(v['contact.emails']);
      out.contact.links = split(v['contact.links']).map(l => { const [label, href] = l.split('|').map(x => x.trim()); return { label, href: href || '' }; });
      out.contact.offices = split(v['contact.offices']).map(l => { const [label, ...rest] = l.split('|'); return { label: label.trim(), value: rest.join('|').trim() }; });
      out.donate.amounts = split(v['donate.amounts']).map(x => Number(x.replace(/\D/g, ''))).filter(Boolean);
      out.donate.benefits = split(v['donate.benefits']);
      out.donate.itemOffices = split(v['donate.itemOffices']).map(l => { const [id, label, address, receiver, phone] = l.split('|').map(x => x.trim()); return { id: (id || '').toLowerCase().replace(/[^a-z0-9-]/g, ''), label: label || '', address: address || '', receiver: receiver || '', phone: phone || '' }; }).filter(o => o.id && o.label);
      out.donate.carriers = split(v['donate.carriers']);
      try { const r = await api('/api/admin/settings', { settings: out }); settingsCache = r.settings; toast('Đã lưu cài đặt'); }
      catch (x) { const er = $('.err', form); er.textContent = x.message; er.hidden = false; }
    });
  }

  // ---------- Tài khoản ----------
  async function usersView(main) {
    const d = await api('/api/admin/users');
    main.innerHTML = top('Tài khoản & nhật ký', 'Cấp tài khoản cho cán bộ Phòng/Ban Tổ chức - Hành chính. Người mới phải đổi mật khẩu ở lần đăng nhập đầu.', '<button class="btn accent" id="newU">+ Thêm tài khoản</button>') +
      `<div class="card tbl"><table><thead><tr><th>Tài khoản</th><th>Quyền</th><th>Trạng thái</th><th>Đăng nhập gần nhất</th><th></th></tr></thead><tbody>${d.users.map(u => `<tr><td><b>${esc(u.name || u.username)}</b><span class="sub">${esc(u.username)}</span></td><td>${esc(d.roles[u.role] || u.role)}</td><td><span class="tag ${u.status === 'active' ? 'ok' : 'bad'}">${u.status === 'active' ? 'Hoạt động' : 'Đã khóa'}</span>${u.must_change ? ' <span class="tag warn">Chờ đổi mật khẩu</span>' : ''}</td><td>${dmy(u.last_login) || '—'}</td><td class="acts"><button class="btn sm ghost" data-u="${u.id}">Sửa</button> <button class="btn sm ghost" data-reset="${u.id}">Đặt lại mật khẩu</button> ${u.id !== me.id ? `<button class="btn sm ${u.status === 'active' ? 'danger' : 'ghost'}" data-lock="${u.id}" data-act="${u.status === 'active' ? 'lock' : 'unlock'}">${u.status === 'active' ? 'Khóa' : 'Mở khóa'}</button> <button class="btn sm link" data-del="${u.id}">Xóa</button>` : ''}</td></tr>`).join('')}</tbody></table></div><div class="card"><h2>Nhật ký thao tác</h2><div class="tbl"><table><tbody>${d.audit.map(a => `<tr><td class="sub">${esc(a.at)}</td><td><b>${esc(a.actor)}</b></td><td>${esc(a.action)}</td></tr>`).join('')}</tbody></table></div></div>`;
    const roleOpts = Object.entries(d.roles);
    const post = async body => { try { await api('/api/admin/users', body); toast('Đã cập nhật'); modal.close(); route(); } catch (x) { fail(x); } };
    $('#newU').onclick = () => {
      const m = modal.open(`<h2>Thêm tài khoản</h2><form id="uf">${field('username', 'Tên đăng nhập *', '', { required: true, ph: 'vd: nguyenvana' })}${field('name', 'Họ tên', '')}${field('role', 'Quyền', 'staff', { options: roleOpts })}${field('password', 'Mật khẩu tạm (≥ 8 ký tự) *', '', { required: true })}<div class="modal-acts"><button class="btn">Tạo</button></div></form>`);
      $('#uf', m).addEventListener('submit', e => { e.preventDefault(); post({ action: 'create', ...formData(e.target) }); });
    };
    $$('[data-u]', main).forEach(b => b.onclick = () => {
      const u = d.users.find(x => x.id == b.dataset.u);
      const m = modal.open(`<h2>Sửa ${esc(u.username)}</h2><form id="uf">${field('name', 'Họ tên', u.name)}${field('role', 'Quyền', u.role, { options: roleOpts })}<div class="modal-acts"><button class="btn">Lưu</button></div></form>`);
      $('#uf', m).addEventListener('submit', e => { e.preventDefault(); post({ action: 'update', id: u.id, ...formData(e.target) }); });
    });
    $$('[data-reset]', main).forEach(b => b.onclick = () => { const pw = prompt('Mật khẩu tạm mới (≥ 8 ký tự). Người dùng phải đổi ở lần đăng nhập tới:'); if (pw) post({ action: 'reset', id: b.dataset.reset, password: pw }); });
    $$('[data-lock]', main).forEach(b => b.onclick = () => post({ action: b.dataset.act, id: b.dataset.lock }));
    $$('[data-del]', main).forEach(b => b.onclick = () => { if (confirm('Xóa tài khoản này?')) post({ action: 'delete', id: b.dataset.del }); });
  }

  boot();
})();
