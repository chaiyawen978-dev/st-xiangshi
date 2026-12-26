// 相识时光 · SillyTavern 前端扩展
// 魔法棒 → 相识时光：和当前角色认识第几天、一共聊了多久、多少条消息多少字、聊了几天、最长连续几天、
// 最常在几点聊、第一次说了什么。还会从装上那天起，记下你真正开着这个聊天的时间。
// 底部「所有角色」：按聊天时长给全部角色排个名。
(() => {
    const MODULE = 'xiangshi';
    const ctx = () => { try { return SillyTavern.getContext(); } catch (e) { return {}; } };
    const S = () => { const all = ctx().extensionSettings || {}; if (!all[MODULE] || typeof all[MODULE] !== 'object') all[MODULE] = { live: {} }; if (!all[MODULE].live) all[MODULE].live = {}; return all[MODULE]; };
    const save = () => { try { ctx().saveSettingsDebounced(); } catch (e) { } };
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const headers = () => { try { return ctx().getRequestHeaders?.() || { 'Content-Type': 'application/json' }; } catch (e) { return { 'Content-Type': 'application/json' }; } };
    const post = async (url, body) => { const r = await fetch(url, { method: 'POST', headers: headers(), body: JSON.stringify(body), cache: 'no-cache' }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
    const nameOf = c => String(c?.data?.name || c?.name || '').trim();
    const GAP = 20 * 60 * 1000; // 两条消息隔 20 分钟以上，算新的一次聊天

    /* ---------- 读时间（和酒馆自己认的格式一致） ---------- */
    const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
    function timeOf(v) {
        if (!v) return 0;
        if (typeof v === 'number' || /^\d+$/.test(v)) return Number(v) || 0;
        const s = String(v);
        let m = s.match(/(\w+)\s(\d{1,2}),\s(\d{4})\s(\d{1,2}):(\d{1,2})(am|pm)/i); // June 19, 2023 2:20pm
        if (m) { const mo = MON[m[1].slice(0, 3).toLowerCase()]; if (mo !== undefined) { const h = (parseInt(m[4]) % 12) + (m[6].toLowerCase() === 'pm' ? 12 : 0); return new Date(+m[3], mo, +m[2], h, +m[5]).getTime(); } }
        m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2}) ?@(\d{1,2})h ?(\d{1,2})m ?(\d{1,2})s/); // 2024-07-12@01h31m37s
        if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
        const t = Date.parse(s);
        return Number.isFinite(t) ? t : 0;
    }
    const pad = n => String(n).padStart(2, '0');
    const day = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    const fmtDate = t => t ? `${day(t)} ${pad(new Date(t).getHours())}:${pad(new Date(t).getMinutes())}` : '—';
    const dur = ms => { const m = Math.round(ms / 60000); if (m < 60) return `${m} 分钟`; const h = Math.floor(m / 60); return h < 24 ? `${h} 小时 ${m % 60} 分` : `${Math.floor(h / 24)} 天 ${h % 24} 小时`; };
    const ago = t => { const d = Date.now() - t; if (d < 60000) return '刚刚'; if (d < 3600000) return `${Math.floor(d / 60000)} 分钟前`; if (d < 86400000) return `${Math.floor(d / 3600000)} 小时前`; return `${Math.floor(d / 86400000)} 天前`; };
    const big = n => n >= 10000 ? `${(n / 10000).toFixed(1)} 万` : String(n);

    /* ---------- 统计一个角色 ---------- */
    async function statsOf(avatar) {
        let files = [];
        try { const d = await post('/api/characters/chats', { avatar_url: avatar, simple: true }); files = Array.isArray(d) ? d.map(x => String(x.file_id ?? x.file_name).replace(/\.jsonl$/, '')) : []; } catch (e) { }
        const msgs = [];
        for (const f of files) {
            let chat = [];
            try { chat = await post('/api/chats/get', { avatar_url: avatar, file_name: f }); } catch (e) { }
            if (!Array.isArray(chat)) continue;
            for (const m of chat.slice(1)) {
                if (!m || m.is_system || typeof m.mes !== 'string') continue;
                const t = timeOf(m.send_date);
                if (t) msgs.push({ t, u: !!m.is_user, n: m.mes.replace(/\s/g, '').length, mes: m.mes });
            }
        }
        msgs.sort((a, b) => a.t - b.t);
        const st = { chats: files.length, total: msgs.length, me: 0, ta: 0, words: 0, first: 0, last: 0, est: 0, sessions: 0, days: 0, streak: 0, hours: new Array(24).fill(0), firstMe: '', firstTa: '' };
        if (!msgs.length) return st;
        st.first = msgs[0].t; st.last = msgs[msgs.length - 1].t;
        const daySet = new Set();
        let prev = 0;
        for (const m of msgs) {
            m.u ? st.me++ : st.ta++;
            st.words += m.n;
            st.hours[new Date(m.t).getHours()]++;
            daySet.add(day(m.t));
            if (!prev || m.t - prev > GAP) { st.sessions++; st.est += 60000; } else st.est += m.t - prev;
            prev = m.t;
            if (!st.firstMe && m.u) st.firstMe = m.mes;
            if (!st.firstTa && !m.u) st.firstTa = m.mes;
        }
        st.days = daySet.size;
        const ds = [...daySet].sort(); let run = 0, last = null;
        for (const d of ds) { const t = Date.parse(d + 'T00:00:00'); run = last !== null && Math.round((t - last) / 86400000) === 1 ? run + 1 : 1; st.streak = Math.max(st.streak, run); last = t; }
        return st;
    }
    const knowDays = first => first ? Math.floor((new Date(day(Date.now()) + 'T00:00:00') - new Date(day(first) + 'T00:00:00')) / 86400000) + 1 : 0;

    /* ---------- 记下真正开着聊天的时间 ---------- */
    let lastAct = 0;
    const act = () => { lastAct = Date.now(); };
    function curAvatar() { const c = ctx(); if (c.groupId) return ''; const i = c.characterId; return i !== undefined && i !== null && i !== '' ? (c.characters?.[i]?.avatar || '') : ''; }
    function tick() {
        if (document.visibilityState !== 'visible' || Date.now() - lastAct > 120000) return;
        const av = curAvatar(); if (!av) return;
        const L = S().live; L[av] = (L[av] || 0) + 15000;
        if (!S().since) S().since = Date.now();
        save();
    }

    /* ---------- 页面 ---------- */
    let root = null, view = 'one', rank = null, ranking = false;
    const X = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
    function open() {
        try { const m = document.getElementById('extensionsMenu'); if (m) m.style.display = 'none'; } catch (e) { }
        if (root) return;
        root = document.createElement('div'); root.id = 'xs_root';
        root.innerHTML = `<div class="xs-mask"></div><div class="xs-sheet"><div class="xs-grab"></div>
<div class="xs-hd"><div class="xs-name">相识时光</div><div class="xs-n"></div><button type="button" class="xs-x" data-act="close" aria-label="关闭">${X}</button></div>
<div class="xs-body"></div><div class="xs-foot"></div></div>`;
        document.body.appendChild(root);
        void root.offsetHeight; root.classList.add('in');
        root.addEventListener('click', e => {
            if (e.target.classList.contains('xs-mask')) return close();
            const b = e.target.closest('[data-act]'); if (!b) return;
            const a = b.dataset.act;
            if (a === 'close') close();
            else if (a === 'one') { view = 'one'; showOne(); }
            else if (a === 'rank') { view = 'rank'; showRank(); }
            else if (a === 're') { if (view === 'rank') { rank = null; showRank(); } else showOne(); }
        });
        view = curAvatar() ? 'one' : 'rank';
        view === 'one' ? showOne() : showRank();
    }
    function close() { if (!root) return; const r = root; root = null; r.classList.remove('in'); setTimeout(() => r.remove(), 200); }
    const body = h => { if (root) root.querySelector('.xs-body').innerHTML = h; };
    const foot = () => { if (root) root.querySelector('.xs-foot').innerHTML = `<button type="button" class="${view === 'one' ? 'xs-main' : 'xs-sec'}" data-act="one">当前角色</button><button type="button" class="${view === 'rank' ? 'xs-main' : 'xs-sec'}" data-act="rank">所有角色</button><button type="button" class="xs-sec xs-re" data-act="re">刷新</button>`; };

    async function showOne() {
        foot();
        const av = curAvatar();
        const c = (ctx().characters || []).find(x => x.avatar === av);
        if (!c) { root.querySelector('.xs-n').textContent = ''; body('<div class="xs-empty">先打开一个角色的聊天</div>'); return; }
        root.querySelector('.xs-n').textContent = nameOf(c);
        body('<div class="xs-empty">正在翻聊天记录…</div>');
        const st = await statsOf(av);
        if (!root || view !== 'one') return;
        if (!st.total) { body('<div class="xs-empty">还没有聊过天</div>'); return; }
        const live = S().live[av] || 0;
        const maxH = Math.max(...st.hours, 1), topH = st.hours.indexOf(Math.max(...st.hours));
        const cut = s => esc(String(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 80));
        body(`
<div class="xs-hero"><div class="xs-k">和 ${esc(nameOf(c))} 认识</div><div class="xs-big">第 ${knowDays(st.first)} 天</div><div class="xs-sub">第一次聊天 ${fmtDate(st.first)} · 上次 ${ago(st.last)}</div></div>
<div class="xs-grid">
  <div class="xs-cell"><div class="xs-v">${dur(st.est)}</div><div class="xs-l">一共聊了（估算）</div></div>
  <div class="xs-cell"><div class="xs-v">${live ? dur(live) : '记录中'}</div><div class="xs-l">真正陪着的时间</div></div>
  <div class="xs-cell"><div class="xs-v">${big(st.total)}</div><div class="xs-l">条消息 · 你 ${big(st.me)} / TA ${big(st.ta)}</div></div>
  <div class="xs-cell"><div class="xs-v">${big(st.words)}</div><div class="xs-l">字</div></div>
  <div class="xs-cell"><div class="xs-v">${st.days} 天</div><div class="xs-l">聊过天的日子 · ${st.sessions} 次</div></div>
  <div class="xs-cell"><div class="xs-v">${st.streak} 天</div><div class="xs-l">最长连续</div></div>
</div>
<div class="xs-sec-t">最常在 ${topH} 点聊</div>
<div class="xs-bars">${st.hours.map((n, h) => `<div class="xs-bar${h === topH ? ' on' : ''}" style="height:${Math.max(4, Math.round(n / maxH * 100))}%"></div>`).join('')}</div>
<div class="xs-axis"><span>0</span><span>6</span><span>12</span><span>18</span><span>23</span></div>
${st.firstTa || st.firstMe ? `<div class="xs-sec-t">第一次说的话</div>
${st.firstTa ? `<div class="xs-q"><b>TA</b>${cut(st.firstTa)}</div>` : ''}${st.firstMe ? `<div class="xs-q"><b>你</b>${cut(st.firstMe)}</div>` : ''}` : ''}
<div class="xs-note">${st.chats} 段聊天。「一共聊了」按消息时间算，隔 20 分钟以上算新的一次；「真正陪着」从装上插件那天起记录，开着聊天、有在动才算。</div>`);
    }

    async function showRank() {
        foot();
        root.querySelector('.xs-n').textContent = '';
        if (!rank) {
            if (ranking) return;
            ranking = true;
            const list = (ctx().characters || []).filter(c => c?.avatar);
            const out = [];
            for (let i = 0; i < list.length; i++) {
                if (root && view === 'rank') body(`<div class="xs-empty">正在统计 ${i + 1}/${list.length}…</div>`);
                const st = await statsOf(list[i].avatar);
                if (st.total) out.push({ name: nameOf(list[i]), avatar: list[i].avatar, st });
            }
            out.sort((a, b) => b.st.est - a.st.est);
            rank = out; ranking = false;
        }
        if (!root || view !== 'rank') return;
        root.querySelector('.xs-n').textContent = `${rank.length} 个角色`;
        body(rank.length ? rank.map((r, i) => `<div class="xs-row"><div class="xs-no">${i + 1}</div><div class="xs-t"><div class="xs-ti">${esc(r.name)}</div><div class="xs-rs">认识 ${knowDays(r.st.first)} 天 · ${big(r.st.total)} 条 · 上次 ${ago(r.st.last)}</div></div><div class="xs-rv">${dur(r.st.est)}</div></div>`).join('') : '<div class="xs-empty">还没有聊过天</div>');
    }

    /* ---------- 入口 ---------- */
    function wand() {
        if (document.getElementById('xs-wand')) return;
        const m = document.getElementById('extensionsMenu'); if (!m) return;
        const it = document.createElement('div'); it.id = 'xs-wand'; it.className = 'list-group-item flex-container flexGap5 interactable'; it.tabIndex = 0;
        it.innerHTML = '<div class="fa-fw fa-solid fa-hourglass-half extensionsMenuExtensionButton"></div><span>相识时光</span>';
        it.addEventListener('click', open); m.appendChild(it);
    }
    function panel() {
        if (document.getElementById('xs-settings')) return;
        const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings'); if (!host) return;
        const el = document.createElement('div'); el.id = 'xs-settings';
        el.innerHTML = `<div class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header"><b>相识时光</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
<div class="inline-drawer-content"><div class="flex-container"><div class="menu_button" id="xs-open">打开相识时光</div><div class="menu_button" id="xs-clear">清空陪伴记录</div></div>
<small>和每个角色认识多久、聊了多久。入口也在魔法棒里。</small></div></div>`;
        host.appendChild(el);
        el.querySelector('#xs-open').addEventListener('click', open);
        el.querySelector('#xs-clear').addEventListener('click', () => { if (confirm('清空所有角色的「真正陪着的时间」记录？')) { S().live = {}; S().since = Date.now(); save(); } });
    }
    function init() {
        S();
        const ui = () => { wand(); panel(); };
        ui();
        let n = 0; const t = setInterval(() => { ui(); if ((document.getElementById('xs-wand') && document.getElementById('xs-settings')) || ++n > 30) clearInterval(t); }, 1000);
        ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(ev => document.addEventListener(ev, act, { passive: true, capture: true }));
        try { const { eventSource, eventTypes: E } = ctx(); [E?.MESSAGE_RECEIVED, E?.MESSAGE_SENT, E?.STREAM_TOKEN_RECEIVED].filter(Boolean).forEach(t => eventSource.on(t, act)); } catch (e) { }
        setInterval(tick, 15000);
        window.XiangShi = { open };
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
