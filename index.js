// 相识时光 · SillyTavern 前端扩展
// 魔法棒 → 相识时光：整页面板（照「悬浮出字」），首页一格一格，点进去单独一页。
// 和当前角色认识第几天、一共聊了多久、多少条消息多少字、聊过几天、最长连续、最常几点聊、第一句话；所有角色排名。
// 「相识卡片」用「书摘」里的 13 套模板（海棠、晋江、推特、备忘录、书页、网易云、朋友圈、小红书、微信读书、字幕、信纸、豆包、自定义）画，能换配色、存成图片，美化能导入导出。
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

    /* ===== 卡片模板：照搬「书摘」 ===== */
    const CARD_W = 360;
    function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
    function rng(seed) { let a = hash(String(seed)); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    function fmt(ms, style) {
        const d = new Date(ms); const Y = d.getFullYear(), M = d.getMonth() + 1, D = d.getDate(), h = d.getHours(), m = d.getMinutes(), s = d.getSeconds();
        switch (style) {
            case 'cn': return `${Y}年${M}月${D}日`;
            case 'cnt': return `${Y}年${M}月${D}日 ${pad(h)}:${pad(m)}`;
            case 'md': return `${pad(M)}-${pad(D)} ${pad(h)}:${pad(m)}`;
            case 'full': return `${Y}-${pad(M)}-${pad(D)} ${pad(h)}:${pad(m)}:${pad(s)}`;
            case 'x': { const ap = h < 12 ? '上午' : '下午'; const hh = h % 12 === 0 ? 12 : h % 12; return `${ap}${hh}:${pad(m)} · ${Y}年${M}月${D}日`; }
            case 'dot': return `${Y}.${pad(M)}.${pad(D)}`;
            default: return `${Y}-${pad(M)}-${pad(D)} ${pad(h)}:${pad(m)}`;
        }
    }
    function kNum(n) { n = Math.round(n); if (n >= 10000) return (n / 10000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '') + '万'; return String(n); }
    function relTime(mins) { if (mins < 60) return Math.max(1, Math.round(mins)) + '分钟'; if (mins < 1440) return Math.round(mins / 60) + '小时'; return Math.round(mins / 1440) + '天'; }
    const AV_COL = [['#e9eef8', '#5b6f96'], ['#f4eaf0', '#94607a'], ['#e8f3ec', '#4f7f63'], ['#f5efe3', '#8a7347'], ['#ecebf6', '#67629a'], ['#e7f2f5', '#4d7d89'], ['#f3ece8', '#8a6655'], ['#eef0f2', '#66707c']];
    function avColor(name) { const c = AV_COL[hash(String(name || '')) % AV_COL.length]; return `background:${c[0]};color:${c[1]}`; }
    const VOICES = { haitang: '海棠', jj: '晋江', x: '推特', wyy: '网易云', pyq: '朋友圈', xhs: '小红书', wxds: '微信读书', dm: '弹幕', doubao: '豆包' };
    const TPLS = [
        { id: 'haitang', name: '海棠评论区', short: '海棠', voice: 'haitang', sw: ['#fbf4f6', '#d7a3b4'] },
        { id: 'jjwxc', name: '晋江文学城', short: '晋江', voice: 'jj', sw: ['#f3f9ef', '#5aa83c'] },
        { id: 'x', name: '推特 / X', short: '推特', voice: 'x', sw: ['#ffffff', '#1d9bf0'] },
        { id: 'notes', name: 'iPhone 备忘录', short: '备忘录', voice: null, sw: ['#ffffff', '#e3aa00'] },
        { id: 'book', name: '纸质书页', short: '书页', voice: null, sw: ['#fbf8f1', '#9a8f7c'] },
        { id: 'wyy', name: '网易云音乐热评', short: '网易云', voice: 'wyy', sw: ['#ffffff', '#ec4141'] },
        { id: 'pyq', name: '微信朋友圈', short: '朋友圈', voice: 'pyq', sw: ['#ffffff', '#576b95'] },
        { id: 'xhs', name: '小红书笔记', short: '小红书', voice: 'xhs', sw: ['#ffffff', '#ff2442'] },
        { id: 'wxds', name: '微信读书划线', short: '微信读书', voice: 'wxds', sw: ['#ffffff', '#1b88ee'] },
        { id: 'movie', name: '电影字幕截图', short: '字幕', voice: 'dm', sw: ['#0b0b0d', '#e8b25a'] },
        { id: 'letter', name: '手写信纸', short: '信纸', voice: null, sw: ['#fdfaf2', '#9fb4d3'] },
        { id: 'doubao', name: '豆包 AI 对话', short: '豆包', voice: 'doubao', sw: ['#f4f5f9', '#4e7cf6'] },
        { id: 'custom', name: '自定义', short: '自定义', voice: undefined, sw: ['#ffffff', '#7c8db5'] },
    ];
    const tplOf = id => {
        const t = TPLS.find(x => x.id === id) || TPLS[0];
        if (t.id !== 'custom') return t;
        const v = custOpt().voice; return { ...t, voice: v === 'none' ? null : (VOICES[v] ? v : 'haitang') };
    };

    /* ---------------- 卡片配色 ---------------- */
    const CFIELDS = { bg: '背景', paper: '纸张', text: '正文', accent: '主题色', sub: '辅助字', cm: '评论区', link: '昵称' };
    const TPL_COLORS = {
        haitang: { bg: '#f8f1f3', paper: '#ffffff', text: '#2c2629', accent: '#d59aad', sub: '#a0959a', cm: '#ffffff' },
        jjwxc: { bg: '#e9f4e1', paper: '#ffffff', text: '#2a2f27', accent: '#5aa83c', sub: '#929e8b', cm: '#ffffff', link: '#2f6fae' },
        x: { bg: '#ffffff', paper: '#ffffff', text: '#0f1419', accent: '#1d9bf0', sub: '#536471', cm: '#ffffff' },
        notes: { bg: '#fbfbfb', paper: '#ffffff', text: '#1c1c1e', accent: '#e1a500', sub: '#8e8e93' },
        book: { paper: '#fbf8f1', text: '#2e2a24', accent: '#cdbfa5', sub: '#a39a8a' },
        wyy: { bg: '#f6f6f8', paper: '#ffffff', text: '#333333', accent: '#ec4141', sub: '#999999', cm: '#ffffff', link: '#507daf' },
        pyq: { bg: '#ededed', paper: '#ffffff', text: '#191919', accent: '#576b95', sub: '#b2b2b2', cm: '#f7f7f7' },
        xhs: { bg: '#f7f2ec', paper: '#ffffff', text: '#333333', accent: '#ff2442', sub: '#999999', cm: '#ffffff', link: '#13386c' },
        wxds: { bg: '#f5f6f7', paper: '#ffffff', text: '#26282c', accent: '#1b88ee', sub: '#9aa0a6', cm: '#ffffff' },
        movie: { bg: '#1c2b3a', paper: '#0b0b0d', text: '#ffffff', accent: '#e8b25a', sub: '#8a8a8a' },
        letter: { bg: '#e8e2d6', paper: '#fdfaf2', text: '#2b3a55', accent: '#c7d3e6', sub: '#8a8478' },
        doubao: { bg: '#f4f5f9', paper: '#ffffff', text: '#1f2329', accent: '#4e7cf6', sub: '#8f959e' },
        custom: { bg: '#eef0f4', paper: '#ffffff', text: '#22252b', accent: '#7c8db5', sub: '#959aa4', cm: '#f7f8fa' },
    };
    const PALETTES = [
        { n: '奶白', c: { bg: '#f4eee4', paper: '#fffdf8', text: '#3a342c', accent: '#c49a5c', sub: '#a39886', cm: '#fbf7f0' } },
        { n: '银灰', c: { bg: '#eceef2', paper: '#ffffff', text: '#23272e', accent: '#7f8899', sub: '#9aa1ac', cm: '#f6f7f9' } },
        { n: '樱粉', c: { bg: '#fbecf0', paper: '#fffafb', text: '#3b2a30', accent: '#e2849f', sub: '#b39ca4', cm: '#fdf4f6' } },
        { n: '薄荷', c: { bg: '#e6f5ee', paper: '#fbfffd', text: '#22392f', accent: '#45ad84', sub: '#8aa79b', cm: '#f2faf6' } },
        { n: '雾蓝', c: { bg: '#e8eef7', paper: '#fbfcfe', text: '#233040', accent: '#6a8fc2', sub: '#8e9bb0', cm: '#f2f5fa' } },
        { n: '奶茶', c: { bg: '#efe4d8', paper: '#fffaf4', text: '#3e3128', accent: '#ad8462', sub: '#a8968a', cm: '#f8f0e8' } },
        { n: '薰衣草', c: { bg: '#efecf8', paper: '#fdfcff', text: '#2f2a3e', accent: '#9584cc', sub: '#a39cb5', cm: '#f6f4fb' } },
        { n: '杏橘', c: { bg: '#fcefe4', paper: '#fffbf7', text: '#3d2c22', accent: '#ec8e52', sub: '#b49c8c', cm: '#fdf5ee' } },
        { n: '墨黑', c: { bg: '#151619', paper: '#212226', text: '#ecebe7', accent: '#d4b483', sub: '#8d8c88', cm: '#1b1c1f' } },
    ];
    const CUST_D = { fs: 'm', radius: 16, avatar: true, date: true, src: true, comments: true, voice: 'haitang' };
    function custOpt() { return { ...CUST_D }; }
    function hex6(v) {
        let h = String(v || '').trim().replace(/^#/, '').toLowerCase();
        if (/^[0-9a-f]{3}$/.test(h)) h = h.split('').map(c => c + c).join('');
        return /^[0-9a-f]{6}$/.test(h) ? '#' + h : null;
    }
    function rgbOf(h) { h = hex6(h) || '#000000'; return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); }
    function mix(a, b, t) { const x = rgbOf(a), y = rgbOf(b); return '#' + x.map((v, i) => Math.round(v * t + y[i] * (1 - t)).toString(16).padStart(2, '0')).join(''); } // t = a 的占比
    function lum(h) { const [r, g, b] = rgbOf(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; }
    function tplColors(id) {
        const d = TPL_COLORS[id] || TPL_COLORS.haitang; const o = (S().colors || {})[id] || {};
        const c = {}; for (const k of Object.keys(d)) c[k] = hex6(o[k]) || d[k];
        return c;
    }
    function isCustomized(id) { const o = (S().colors || {})[id]; return !!o && Object.keys(o).some(k => hex6(o[k]) && hex6(o[k]) !== (TPL_COLORS[id] || {})[k]); }
    function colorVars(id) {
        const c = tplColors(id); const pa = c.paper, tx = c.text, ac = c.accent;
        const bg = c.bg || pa, cm = c.cm || pa, sub = c.sub;
        const dark = lum(pa) < .25;
        const acT = dark ? mix(ac, '#ffffff', .85) : mix(ac, tx, .72); // 用在文字上的主题色（加深一点保证可读）
        const v = {
            bg, pa, tx, ac, sub, cm, acT,
            tx2: mix(tx, sub, .55), onac: lum(ac) > .55 ? mix(tx, '#000000', .9) : '#ffffff',
            ac06: mix(ac, pa, .07), ac12: mix(ac, pa, .14), ac25: mix(ac, pa, .3), ac45: mix(ac, pa, .5), ac70: mix(ac, pa, .72),
            line: mix(tx, pa, .08), line2: mix(tx, pa, .14),
            cline: mix(tx, cm, .08), csoft: mix(tx, cm, .04), cac06: mix(ac, cm, .08),
            bgl: mix(bg, pa, .45), bgxl: mix(bg, pa, .3), bgline: mix(tx, bg, .1), bgac: mix(ac, bg, .3), bgT: mix(acT, bg, .9),
            link: c.link || acT, stroke: lum(tx) > .4 ? '#000000' : '#ffffff',
            ub: dark ? mix(ac, pa, .35) : mix(ac, pa, .16), ubT: dark ? '#ffffff' : tx, ubL: ac,
        };
        return Object.entries(v).map(([k, x]) => `--c-${k}:${x};`).join('');
    }
    function cardStyle(id) {
        let st = cardFontStyle() + colorVars(id);
        if (id === 'custom') { const o = custOpt(); st += `--c-r:${Math.max(0, Math.min(28, +o.radius || 0))}px;--c-fs:${({ s: 14.5, m: 16, l: 18 })[o.fs] || 16}px;`; }
        return st;
    }
    function paras(t) { return String(t).split(/\n+/).map(x => x.trim()).filter(Boolean).map(x => `<p>${esc(x)}</p>`).join(''); }
    function cAv(name, src, cls) { return `<span class="${cls}">${src ? `<img src="${esc(src)}" alt="">` : `<i style="${avColor(name)}">${esc(Array.from(String(name || '?'))[0] || '?')}</i>`}</span>`; }
    function commentsOf(ex, voice) { return ex.cms || []; }
    function asciiHandle(name, seed) {
        const a = String(name || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
        return a.length >= 3 ? a.slice(0, 15) : 'u' + (hash(seed + name) % 900000 + 100000);
    }
    const SVG = {
        xReply: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M1.75 10c0-4.42 3.58-8 8-8h4.37c4.48 0 8.13 3.64 8.13 8.13 0 2.96-1.6 5.68-4.2 7.1L10 21.73v-3.73H9.75c-4.42 0-8-3.58-8-8zm8-6c-3.32 0-6 2.69-6 6s2.68 6 6 6H12v2.36l4.95-2.88c1.96-1.07 3.3-3.13 3.3-5.35 0-3.38-2.75-6.13-6.13-6.13z"/></svg>',
        xRt: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4.5 3.88l4.43 4.14-1.36 1.46L5.5 7.55V16c0 1.1.9 2 2 2H13v2H7.5c-2.21 0-4-1.79-4-4V7.55L1.43 9.48.07 8.02 4.5 3.88zM16.5 6H11V4h5.5c2.21 0 4 1.79 4 4v8.45l2.07-1.93 1.36 1.46-4.43 4.14-4.43-4.14 1.36-1.46 2.07 1.93V8c0-1.1-.9-2-2-2z"/></svg>',
        xLike: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M16.7 5.5c-1.11-.03-2.39.49-3.88 2.16L12 8.6l-.82-.94C9.69 5.99 8.41 5.47 7.3 5.5c-1.13.03-2.12.6-2.8 1.39-1.36 1.6-1.41 4.27.74 6.62 1.7 1.87 4.29 4.11 6.76 5.73 2.47-1.62 5.06-3.86 6.76-5.73 2.15-2.35 2.1-5.02.74-6.62-.68-.79-1.67-1.36-2.8-1.39zm4.25 8.44c-1.86 2.04-4.68 4.47-7.4 6.21l-.55.35-.55-.35c-2.72-1.74-5.54-4.17-7.4-6.21-2.68-2.93-2.81-6.65-.79-9.02C5.2 3.84 6.6 3.04 8.24 3c1.42-.04 2.76.52 3.76 1.42C13 3.52 14.34 2.96 15.76 3c1.64.04 3.04.84 3.98 1.92 2.02 2.37 1.89 6.09-.79 9.02z"/></svg>',
        xView: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M8.75 21V3h2v18h-2zM18 21V8.5h2V21h-2zM4 21l.004-10h2L6 21H4zm9.248 0v-7h2v7h-2z"/></svg>',
        xMark: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4.5C4 3.12 5.12 2 6.5 2h11C18.88 2 20 3.12 20 4.5v18.44l-8-5.71-8 5.71V4.5zM6.5 4c-.28 0-.5.22-.5.5v14.56l6-4.29 6 4.29V4.5c0-.28-.22-.5-.5-.5h-11z"/></svg>',
        xShare: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.59l5.7 5.7-1.41 1.42L13 6.41V16h-2V6.41l-3.3 3.3-1.41-1.42L12 2.59zM21 15l-.02 3.51c0 1.38-1.12 2.49-2.5 2.49H5.5C4.11 21 3 19.88 3 18.5V15h2v3.5c0 .28.22.5.5.5h12.98c.28 0 .5-.22.5-.5L19 15h2z"/></svg>',
        xVer: '<svg viewBox="0 0 22 22"><path class="sz-ver-b" fill="#1d9bf0" d="M20.4 11c0-1.4-.8-2.6-1.9-3.2.4-1.2.1-2.6-.8-3.5-.9-.9-2.3-1.2-3.5-.8C13.6 2.4 12.4 1.6 11 1.6S8.4 2.4 7.8 3.5c-1.2-.4-2.6-.1-3.5.8-.9.9-1.2 2.3-.8 3.5C2.4 8.4 1.6 9.6 1.6 11s.8 2.6 1.9 3.2c-.4 1.2-.1 2.6.8 3.5.9.9 2.3 1.2 3.5.8.6 1.1 1.8 1.9 3.2 1.9s2.6-.8 3.2-1.9c1.2.4 2.6.1 3.5-.8.9-.9 1.2-2.3.8-3.5 1.1-.6 1.9-1.8 1.9-3.2z"/><path class="sz-ver-c" fill="#fff" d="M9.6 14.9l-3.4-3.4 1.3-1.3 2.1 2.1 4.9-5.2 1.3 1.2z"/></svg>',
        nBack: '<svg viewBox="0 0 12 20"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M10 2L2 10l8 8"/></svg>',
        nShare: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="M12 3v12M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>',
        nMore: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="7.5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="16.5" cy="12" r="1.4" fill="currentColor"/></svg>',
        nList: '<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="5" cy="6.5" r="2"/><circle cx="5" cy="12.5" r="2"/><circle cx="5" cy="18.5" r="2"/><path d="M10 6.5h10M10 12.5h10M10 18.5h10"/></g></svg>',
        nCam: '<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 8.5A1.5 1.5 0 0 1 4.5 7H7l1.5-2.5h7L17 7h2.5A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/><circle cx="12" cy="13.2" r="3.6"/></g></svg>',
        nPen: '<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M8.5 15.5l1-3 5-5 2 2-5 5z"/></g></svg>',
        nNew: '<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 13v6.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 3 19.5v-13A1.5 1.5 0 0 1 4.5 5H11"/><path d="M10 14l1-3.5L19.5 2 22 4.5l-8.5 8.5z"/></g></svg>',
        thumb: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M7 10v10H4V10zM7 10l4-7c1.6 0 2.6 1.2 2.2 2.8L12.6 9H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7"/></svg>',
        thumbD: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M7 14V4H4v10zM7 14l4 7c1.6 0 2.6-1.2 2.2-2.8L12.6 15H19a2 2 0 0 0 2-2.3l-1.2-7A2 2 0 0 0 17.8 4H7"/></svg>',
        play: '<svg viewBox="0 0 12 14"><path fill="currentColor" d="M1 1.2v11.6c0 .5.6.8 1 .5l9.2-5.8c.4-.3.4-.8 0-1.1L2 .7c-.4-.3-1 0-1 .5z"/></svg>',
        pqHeart: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/></svg>',
        pen: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg>',
        star: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>',
        bubble: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M4 12a8 7 0 1 1 3.4 5.8L4 19.5l1-3.4A6.6 6.6 0 0 1 4 12z"/></svg>',
        copy: '<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/></g></svg>',
        redo: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/></svg>',
        phone: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M6.5 3.5l3 .5 1.5 4-2 1.5a11 11 0 0 0 5.5 5.5l1.5-2 4 1.5.5 3c0 1-1 2-2 2C10.8 19.5 4.5 13.2 4.5 5.5c0-1 1-2 2-2z"/></svg>',
        plus: '<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"/><path d="M12 7.5v9M7.5 12h9"/></g></svg>',
        dbFace: '<svg viewBox="0 0 32 32"><defs><linearGradient id="szdbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7fb2ff"/><stop offset="1" stop-color="#4e6ef6"/></linearGradient></defs><circle cx="16" cy="16" r="16" fill="url(#szdbg)"/><ellipse cx="16" cy="18" rx="10" ry="8.5" fill="#fff"/><circle cx="12.3" cy="17.3" r="1.6" fill="#1f2a44"/><circle cx="19.7" cy="17.3" r="1.6" fill="#1f2a44"/><path d="M13.6 21.2q2.4 1.8 4.8 0" fill="none" stroke="#1f2a44" stroke-width="1.3" stroke-linecap="round"/><path d="M9 9.5q2-4 4.5-1.6M23 9.5q-2-4-4.5-1.6" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>',
        heart: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/></svg>',
    };
    function mdParas(t) { return String(t).split(/\n+/).map(x => x.trim()).filter(Boolean).map(x => `<p>${esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</p>`).join(''); }
    function splitSubs(text, max = 15) {
        const t = String(text).replace(/[「」“”"『』]/g, '').replace(/\s+/g, ' ').trim();
        const parts = t.split(/(?<=[。！？!?…；;，,、—\n])/).map(x => x.trim()).filter(Boolean);
        const out = []; let cur = '';
        for (const p of parts) { if (cur && Array.from(cur + p).length > max) { out.push(cur); cur = p; } else cur += p; }
        if (cur) out.push(cur);
        let res = out.map(x => x.replace(/[，,。、；;]+$/, '').trim()).filter(Boolean);
        while (res.length > 6) { const last = res.pop(); res[res.length - 1] += ' ' + last; }
        return res.length ? res : [t];
    }
    const REGIONS = ['江苏', '上海', '浙江', '广东', '北京', '四川', '湖北', '福建', '山东', '重庆'];
    const FRIENDS = ['阿柚', 'Momo', '小林', '周周', '橘子汽水', 'Ray', '芒果布丁', '陈同学'];
    function authorTag(voice) { return ['x', 'pyq', 'xhs'].includes(voice) ? '本人' : '作者'; }
    function renderCard(ex, tplId, opt = {}) {
        const t = tplOf(tplId); const r = rng(ex.id + t.id);
        const note = ex.note || '';
        const book = bookTitle(ex); const ch = chapterNo(ex);
        const cdata = ex.xhs || null;
        const cms = commentsOf(ex, t.voice);
        const has = cms.length > 0; // 没有评论时不渲染任何评论区
        const nAll = cms.length + cms.reduce((a, c) => a + c.replies.length, 0);
        const d = new Date(ex.saidAt);
        let body = '';
        if (t.id === 'haitang') {
            let mins = 3;
            const cm = cms.map((c, i) => {
                mins += 2 + r() * 50;
                const rep = c.replies.length ? `<div class="ht-rs">${c.replies.map(x => `<div class="ht-r${x.author ? ' au' : ''}"><b>${esc(x.nick)}</b>${x.author ? '<em>作者</em>' : ''}：${esc(x.text)}</div>`).join('')}</div>` : '';
                return `<div class="ht-c">${cAv(c.nick, c.av || '', 'ht-av')}<div class="ht-cb"><div class="ht-cn"><b>${esc(c.nick)}</b>${c.author ? '<em>作者</em>' : ''}${i < 2 && c.likes > 0 ? '<span class="ht-hot">热评</span>' : ''}<span class="ht-fl">${i + 1}楼</span></div><div class="ht-ct">${esc(c.text)}</div>${rep}<div class="ht-cf"><span>${fmt(ex.saidAt + mins * 60e3, 'md')}</span><span class="ht-like">${SVG.heart}${c.likes}</span><span>回复</span></div></div></div>`;
            }).join('');
            body = `<div class="szc szc-ht">
    <div class="ht-top"><span class="ht-logo">海棠</span><span class="ht-crumb">${esc(book)} · 第${ch}章</span></div>
    <div class="ht-page">
    <div class="ht-chap">第${ch}章</div>
    <div class="ht-who">${cAv(ex.charName, ex.charAvatar, 'ht-av ht-av-s')}<span>${esc(ex.charName)}</span><small>${fmt(ex.saidAt, 'cnt')}</small></div>
    <div class="ht-text">${paras(ex.text)}</div>
    ${note ? `<div class="ht-note"><b>批注</b>${esc(note)}</div>` : ''}
    <div class="ht-src">—— 摘自《${esc(book)}》</div>
    </div>
    ${has ? `<div class="ht-cmh"><b>评论区</b><span>${nAll} 条</span><span class="ht-tab"><i class="on">最热</i><i>最新</i></span></div>
    <div class="ht-cms">${cm}</div>` : ''}
    <div class="ht-foot">海棠书摘 · ${fmt(ex.savedAt, 'dot')}</div>
    </div>`;
        } else if (t.id === 'jjwxc') {
            let secs = 60;
            const cm = cms.map((c, i) => {
                secs += 40 + r() * 1800;
                const tag = c.tag || (r() < .3 ? '分评' : `第${ch}章`);
                const rep = c.replies.map(x => x.author
                    ? `<div class="jj-au"><b>[作者回复]</b> ${esc(x.text)}</div>`
                    : `<div class="jj-rp"><b>${esc(x.nick)}</b> 回复：${esc(x.text)}</div>`).join('');
                return `<div class="jj-c"><div class="jj-cm"><span class="jj-no">№${i + 1}</span> 网友：<b>${esc(c.nick)}</b><span class="jj-sc">打分：2</span></div>
    <div class="jj-ct">${tag === '分评' ? `<span class="jj-tg fen">分评</span>` : ''}${esc(c.text)}</div>${rep}
    <div class="jj-cf"><span>发表时间：${fmt(ex.saidAt + secs * 1000, 'full')}</span><span>所评章节：${tag === '分评' ? ch : (String(tag).match(/\d+/)?.[0] || ch)}</span></div></div>`;
            }).join('');
            body = `<div class="szc szc-jj">
    <div class="jj-top"><span class="jj-logo">晋江文学城</span><span class="jj-url">www.jjwxc.net</span></div>
    <div class="jj-nav">首页 &gt; ${esc(book)} &gt; 第${ch}章</div>
    <div class="jj-page">
    <div class="jj-book">《${esc(book)}》</div>
    <div class="jj-chap">第${ch}章</div>
    <div class="jj-info">作者：${esc(ex.charName)}　　发表时间：${fmt(ex.saidAt, 'full')}</div>
    <div class="jj-text">${paras(ex.text)}</div>
    <div class="jj-say"><div class="jj-say-h">作者有话要说：</div>${note ? esc(note) : '感谢在期间为我投出霸王票或灌溉营养液的小天使哦~<br>感谢投出地雷的小天使：一只鸽子 1个；'}</div>
    <div class="jj-btns"><span>&lt; 上一章</span><span>目录</span><span>下一章 &gt;</span></div>
    </div>
    ${has ? `<div class="jj-cmh"><b>读者评论</b><span>（本章共 ${cms.length} 条）</span><span class="jj-pin">[霸王票] [营养液]</span></div>
    <div class="jj-cms">${cm}</div>` : ''}
    <div class="jj-foot">晋江文学城 · 书摘 ${fmt(ex.savedAt, 'dot')}</div>
    </div>`;
        } else if (t.id === 'x') {
            const ch2 = ex.comments?.x?.charHandle || asciiHandle(ex.charName, ex.id);
            const sumL = cms.reduce((a, c) => a + c.likes, 0);
            const likes = Math.max(sumL * (3 + r() * 4), 800 + r() * 4000), rts = likes * (.12 + r() * .15), quotes = rts * (.08 + r() * .1), marks = likes * (.05 + r() * .08), views = likes * (18 + r() * 20);
            let mins = 2;
            const rep = (c, isTop) => {
                mins += 1 + r() * 40;
                const h = c.handle || asciiHandle(c.nick, ex.id + c.nick);
                const isChar = c.author;
                const nm = isChar ? ex.charName : c.nick; const hh = isChar ? ch2 : h;
                const lk = c.likes || Math.round(r() * 40);
                return `<div class="x-rp${isTop ? '' : ' sub'}">${cAv(nm, isChar ? ex.charAvatar : (c.av || ''), 'x-av x-av-r')}<div class="x-rb"><div class="x-rh"><b>${esc(nm)}</b>${isChar ? SVG.xVer : ''}<span>@${esc(hh)} · ${relTime(mins)}</span></div><div class="x-to">回复 <span>@${esc(isTop ? ch2 : (c._to || ch2))}</span></div><div class="x-rt">${esc(c.text)}</div>
    <div class="x-ra"><span>${SVG.xReply}${isTop && c.replies?.length ? c.replies.length : ''}</span><span>${SVG.xRt}${lk > 30 ? kNum(lk / 8) : ''}</span><span>${SVG.xLike}${lk ? kNum(lk) : ''}</span><span>${SVG.xView}${kNum(lk * 23 + 40)}</span></div></div></div>`;
            };
            const cm = cms.map(c => {
                const h = c.handle || asciiHandle(c.nick, ex.id + c.nick);
                return `<div class="x-th">${rep(c, true)}${(c.replies || []).map(x => rep({ ...x, _to: h }, false)).join('')}</div>`;
            }).join('');
            body = `<div class="szc szc-x">
    <div class="x-top"><span class="x-back">${SVG.nBack}</span><b>帖子</b></div>
    <div class="x-post">
    <div class="x-head">${cAv(ex.charName, ex.charAvatar, 'x-av')}<div class="x-id"><div><b>${esc(ex.charName)}</b>${SVG.xVer}</div><span>@${esc(ch2)}</span></div><span class="x-more">···</span></div>
    <div class="x-text">${paras(ex.text)}</div>
    <div class="x-time">${fmt(ex.saidAt, 'x')} · <b>${kNum(views)}</b> 查看</div>
    <div class="x-stats"><span><b>${kNum(rts)}</b> 转帖</span><span><b>${kNum(quotes)}</b> 引用</span><span><b>${kNum(likes)}</b> 喜欢</span><span><b>${kNum(marks)}</b> 书签</span></div>
    <div class="x-acts">${SVG.xReply}${SVG.xRt}${SVG.xLike}${SVG.xMark}${SVG.xShare}</div>
    </div>
    ${note ? `<div class="x-note"><b>批注</b>${esc(note)}</div>` : ''}
    ${has ? `<div class="x-cms">${cm}</div>` : '<div class="x-end"></div>'}
    </div>`;
        } else if (t.id === 'notes') {
            const tags = (ex.tags || []).map(x => `<span>#${esc(x)}</span>`).join(' ');
            body = `<div class="szc szc-nt">
    <div class="nt-bar"><span class="nt-back">${SVG.nBack}<span>备忘录</span></span><span class="nt-ic">${SVG.nShare}${SVG.nMore}</span></div>
    <div class="nt-date">${fmt(ex.saidAt, 'cnt')}</div>
    <div class="nt-page">
    <div class="nt-title">${esc(ex.title || ex.charName)}</div>
    <div class="nt-body">${paras(ex.text)}</div>
    ${note ? `<div class="nt-body nt-mine"><p>${esc(note)}</p></div>` : ''}
    ${tags ? `<div class="nt-tags">${tags}</div>` : ''}
    <div class="nt-src">—— 《${esc(book)}》</div>
    </div>
    <div class="nt-tool">${SVG.nList}${SVG.nCam}${SVG.nPen}${SVG.nNew}</div>
    </div>`;
        } else if (t.id === 'book') {
            const pg = 12 + (hash(ex.id) % 280);
            body = `<div class="szc szc-bk">
    <div class="bk-run"><span>${esc(book)}</span></div>
    <div class="bk-text">${paras(ex.text)}</div>
    ${note ? `<div class="bk-note">${esc(note)}</div>` : ''}
    <div class="bk-src">—— ${esc(ex.charName)}　${fmt(ex.saidAt, 'cn')}</div>
    <div class="bk-pg">${pg}</div>
    </div>`;
        } else if (t.id === 'wyy') {
            const lines = splitSubs(ex.text, 16);
            let days = 0;
            const cm = cms.map((c, i) => {
                days += r() * 40;
                const rp = c.replies.length ? `<div class="wy-rs">${c.replies.slice(0, 2).map(x => `<p><b>${esc(x.nick)}</b>：${esc(x.text)}</p>`).join('')}${c.replies.length > 2 ? `<span>共${c.replies.length}条回复 &gt;</span>` : ''}</div>` : '';
                return `<div class="wy-c">${cAv(c.nick, c.av || '', 'wy-av')}<div class="wy-cb"><div class="wy-ch"><div class="wy-cn"><b>${esc(c.nick)}</b><small>${fmt(ex.saidAt + days * 864e5, 'cn')}</small></div><span class="wy-like${i === 0 ? ' on' : ''}">${c.likes ? kNum(c.likes) : ''}${SVG.thumb}</span></div><div class="wy-ct">${esc(c.text)}</div>${rp}</div></div>`;
            }).join('');
            body = `<div class="szc szc-wy">
    <div class="wy-bar"><span class="wy-back">${SVG.nBack}</span><b>${has ? `评论(${kNum(nAll * 37 + 12)})` : '歌词'}</b></div>
    <div class="wy-song"><span class="wy-cover">${ex.charAvatar ? `<img src="${esc(ex.charAvatar)}" alt="">` : `<i>♪</i>`}</span><div class="wy-si"><b>${esc(book)}</b><small>${esc(ex.charName)}</small></div><span class="wy-play">${SVG.play}</span></div>
    <div class="wy-lrc">${lines.map((x, i) => `<p${i === 0 ? ' class="on"' : ''}>${esc(x)}</p>`).join('')}</div>
    ${note ? `<div class="wy-note"><b>我的评论</b>${esc(note)}</div>` : ''}
    ${has ? `<div class="wy-sec">精彩评论</div><div class="wy-cms">${cm}</div>` : ''}
    <div class="wy-foot">网易云音乐 · 书摘 ${fmt(ex.savedAt, 'dot')}</div>
    </div>`;
        } else if (t.id === 'pyq') {
            const nameOf = c => c.author ? ex.charName : c.nick;
            const likers = [...new Set([userName(), ...FRIENDS.filter(() => r() < .45)])].slice(0, 12);
            const rows = [];
            if (has && note) rows.push(`<p><b>${esc(userName())}</b>：${esc(note)}</p>`);
            cms.forEach(c => { rows.push(`<p><b>${esc(nameOf(c))}</b>：${esc(c.text)}</p>`); c.replies.forEach(x => rows.push(`<p><b>${esc(nameOf(x))}</b> 回复 <b>${esc(nameOf(c))}</b>：${esc(x.text)}</p>`)); });
            body = `<div class="szc szc-pq">
    <div class="pq-bar"><span class="pq-back">${SVG.nBack}</span><b>详情</b><span class="pq-more">···</span></div>
    <div class="pq-post">
    ${cAv(ex.charName, ex.charAvatar, 'pq-av')}
    <div class="pq-main">
    <div class="pq-nick">${esc(ex.charName)}</div>
    <div class="pq-text">${paras(ex.text)}</div>
    <div class="pq-meta"><span>${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}</span><span class="pq-op"><i></i><i></i></span></div>
    ${has ? `<div class="pq-box">${likers.length ? `<div class="pq-likes">${SVG.pqHeart}<span>${likers.map(esc).join('，')}</span></div>` : ''}<div class="pq-cms">${rows.join('')}</div></div>` : ''}
    </div>
    </div>
    </div>`;
        } else if (t.id === 'xhs') {
            const title = (cdata?.title || '').trim() || Array.from(String(ex.text).replace(/\s+/g, ' ')).slice(0, 15).join('') + '…';
            const topics = (cdata?.topics?.length ? cdata.topics : (ex.tags || [])).slice(0, 5);
            const region = REGIONS[hash(ex.id) % REGIONS.length];
            const sumL = cms.reduce((a, c) => a + c.likes, 0);
            const likes = Math.max(sumL * (6 + r() * 6), 300 + r() * 3000), favs = likes * (.3 + r() * .4);
            const long = Array.from(ex.text).length;
            let mins = 2;
            const one = (c, sub) => {
                mins += 3 + r() * 300;
                const nm = c.author ? ex.charName : c.nick;
                return `<div class="xh-c${sub ? ' sub' : ''}">${cAv(nm, c.author ? ex.charAvatar : (c.av || ''), 'xh-cav')}<div class="xh-cb"><div class="xh-cn">${esc(nm)}${c.author ? '<em>作者</em>' : ''}</div><div class="xh-ct">${esc(c.text)}</div><div class="xh-cf">${fmt(ex.saidAt + mins * 60e3, 'md').slice(0, 5)} ${REGIONS[(hash(nm) >>> 3) % REGIONS.length]}<span>回复</span></div></div><span class="xh-cl">${SVG.heart}<small>${c.likes || ''}</small></span></div>`;
            };
            body = `<div class="szc szc-xh">
    <div class="xh-bar"><span class="xh-back">${SVG.nBack}</span>${cAv(ex.charName, ex.charAvatar, 'xh-av')}<b>${esc(ex.charName)}</b><span class="xh-follow">关注</span><span class="xh-share">${SVG.nShare}</span></div>
    <div class="xh-cover"><div class="xh-cq${long > 110 ? ' sm' : long < 40 ? ' lg' : ''}">${paras(ex.text)}</div><div class="xh-cs">— ${esc(ex.charName)}</div></div>
    <div class="xh-dots"><i class="on"></i><i></i><i></i></div>
    <div class="xh-body">
    <div class="xh-title">${esc(title)}</div>
    <div class="xh-desc">${note ? esc(note) : `摘自《${esc(book)}》第${ch}章`}</div>
    ${topics.length ? `<div class="xh-tags">${topics.map(x => `<span>#${esc(String(x).replace(/^#/, ''))}</span>`).join('')}</div>` : ''}
    <div class="xh-date">${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${region}</div>
    </div>
    ${has ? `<div class="xh-cmh">共 ${nAll} 条评论</div><div class="xh-cms">${cms.map(c => one(c, false) + c.replies.map(x => one(x, true)).join('')).join('')}</div>` : ''}
    <div class="xh-foot"><span class="xh-in">${SVG.pen}说点什么...</span><span>${SVG.heart}${kNum(likes)}</span><span>${SVG.star}${kNum(favs)}</span><span>${SVG.bubble}${has ? nAll : ''}</span></div>
    </div>`;
        } else if (t.id === 'wxds') {
            const marks = 80 + (hash(ex.id + 'm') % 4200);
            let days = 0;
            const cm = cms.map(c => {
                days += r() * 20;
                const rp = c.replies.length ? `<div class="wd-rs">${c.replies.map(x => `<p><b>${esc(x.nick)}</b>：${esc(x.text)}</p>`).join('')}</div>` : '';
                return `<div class="wd-c">${cAv(c.nick, c.av || '', 'wd-av')}<div class="wd-cb"><div class="wd-cn"><b>${esc(c.nick)}</b><small>${fmt(ex.saidAt + days * 864e5, 'cn')}</small></div><div class="wd-ct">${esc(c.text)}</div>${rp}<div class="wd-cf"><span>${SVG.thumb}${c.likes || '赞'}</span><span>${SVG.bubble}${c.replies.length || '回复'}</span></div></div></div>`;
            }).join('');
            body = `<div class="szc szc-wd">
    <div class="wd-bar"><span>${esc(book)}</span><span>第${ch}章</span></div>
    <div class="wd-page">
    <div class="wd-text">${String(ex.text).split(/\n+/).map(x => x.trim()).filter(Boolean).map(x => `<p><span class="wd-ul">${esc(x)}</span></p>`).join('')}</div>
    <div class="wd-cnt">${kNum(marks)} 人划线</div>
    ${note ? `<div class="wd-mine"><div class="wd-mh">${SVG.pen}我的想法</div>${esc(note)}</div>` : ''}
    </div>
    ${has ? `<div class="wd-cms"><div class="wd-cmh"><b>热门想法</b><span>${nAll}</span></div>${cm}</div>` : ''}
    <div class="wd-book"><span class="wd-cover"><b>${esc(Array.from(book).slice(0, 6).join(''))}</b></span><div class="wd-bi"><b>${esc(book)}</b><small>${esc(ex.charName)} 著</small></div><span class="wd-read">阅读</span></div>
    </div>`;
        } else if (t.id === 'movie') {
            const subs = splitSubs(ex.text);
            const scene = `<div class="mv-scene">${ex.charAvatar ? `<img class="mv-img" src="${esc(ex.charAvatar)}" alt="">` : ''}<i class="mv-glow"></i><i class="mv-vig"></i></div>`;
            const dms = [];
            cms.forEach(c => { dms.push(c.text); c.replies.forEach(x => dms.push(x.text)); });
            const lane = (list, rowsN, top) => list.map((x, i) => `<span class="${r() < .18 ? 'hl' : ''}" style="top:${top + (i % rowsN) * 23}px;left:${Math.round(r() * 200 - 20 + Math.floor(i / rowsN) * 150)}px">${esc(x.slice(0, 24))}</span>`).join('');
            const tc = hash(ex.id + 'tc'); const tcs = `${pad(Math.floor(tc % 2) + 0)}:${pad(tc % 60)}:${pad((tc >>> 6) % 60)}`;
            body = `<div class="szc szc-mv">
    <div class="mv-frame">${scene}${has ? `<div class="mv-dm">${lane(dms.slice(0, 10), 4, 18)}</div>` : ''}<div class="mv-sub">${esc(subs[0])}</div></div>
    ${subs.slice(1).map(x => `<div class="mv-strip">${scene}<div class="mv-sub">${esc(x)}</div></div>`).join('')}
    <div class="mv-cap"><span>《${esc(book)}》</span><span>${esc(ex.charName)}</span><span>${tcs}</span></div>
    ${note ? `<div class="mv-note">${esc(note)}</div>` : ''}
    </div>`;
        } else if (t.id === 'letter') {
            body = `<div class="szc szc-lt"><div class="lt-paper">
    <div class="lt-to">${esc(ex.to || "见字如面")}：</div>
    <div class="lt-text">${paras(ex.text)}</div>
    ${note ? `<div class="lt-ps">附：${esc(note)}</div>` : ''}
    <div class="lt-sign"><p>${esc(ex.charName)}</p><p>${fmt(ex.saidAt, 'cn')}</p></div>
    </div></div>`;
        } else if (t.id === 'doubao') {
            const main = cms.find(c => !/追问/.test(c.nick)) || cms[0];
            const sugg = cms.filter(c => c !== main).slice(0, 3);
            body = `<div class="szc szc-db">
    <div class="db-bar"><span class="db-back">${SVG.nBack}</span><span class="db-logo">${SVG.dbFace}</span><div class="db-id"><b>豆包</b><small>内容由 AI 生成</small></div><span class="db-ic">${SVG.phone}${SVG.nMore}</span></div>
    <div class="db-chat">
    <div class="db-u"><div class="db-ub"><div class="db-quote"><b>${esc(ex.charName)}</b>${paras(ex.text)}</div>${note ? `<div class="db-ask">${esc(note)}</div>` : (has ? '<div class="db-ask">这句话你怎么看？</div>' : '')}</div></div>
    ${has && main ? `<div class="db-a">${mdParas(main.text)}<div class="db-acts">${SVG.copy}${SVG.redo}${SVG.thumb}${SVG.thumbD}${SVG.nShare}</div></div>
    ${sugg.length ? `<div class="db-sg">${sugg.map(x => `<span>${esc(x.text)}<i>→</i></span>`).join('')}</div>` : ''}` : ''}
    </div>
    <div class="db-in"><span class="db-in-c">${SVG.nCam}</span><span class="db-in-t">发消息或按住说话…</span><span class="db-in-p">${SVG.plus}</span></div>
    </div>`;
        } else { // custom
            const o = custOpt(); const vc = t.voice; const showCm = has && o.comments;
            const head = o.avatar || o.date;
            const cm = cms.map(c => {
                const nm = c.author && ['x', 'pyq', 'xhs'].includes(vc) ? ex.charName : c.nick;
                return `<div class="cu-c">${o.avatar ? cAv(nm, c.author ? ex.charAvatar : (c.av || ''), 'cu-cav') : ''}<div class="cu-cb"><div class="cu-cn"><b>${esc(nm)}</b>${c.author ? `<em>${authorTag(vc)}</em>` : ''}${c.likes ? `<small>♡ ${kNum(c.likes)}</small>` : ''}</div><div class="cu-ct">${esc(c.text)}</div>${c.replies.length ? `<div class="cu-rs">${c.replies.map(x => `<p><b>${esc(x.author && ['x', 'pyq', 'xhs'].includes(vc) ? ex.charName : x.nick)}</b>${x.author ? `<em>${authorTag(vc)}</em>` : ''}：${esc(x.text)}</p>`).join('')}</div>` : ''}</div></div>`;
            }).join('');
            body = `<div class="szc szc-cu">
    <div class="cu-card">
    ${head ? `<div class="cu-head">${o.avatar ? cAv(ex.charName, ex.charAvatar, 'cu-av') : ''}<div class="cu-id"><b>${esc(ex.charName)}</b>${o.date ? `<small>${fmt(ex.saidAt, 'cnt')}</small>` : ''}</div></div>` : ''}
    <div class="cu-q">“</div>
    <div class="cu-text">${paras(ex.text)}</div>
    ${note ? `<div class="cu-note">${esc(note)}</div>` : ''}
    ${o.src || !head ? `<div class="cu-src">—— ${head ? '' : esc(ex.charName) + (o.src ? ' · ' : '')}${o.src ? `《${esc(book)}》` : ''}</div>` : ''}
    </div>
    ${showCm ? `<div class="cu-cms"><div class="cu-cmh">评论 · ${nAll}</div>${cm}</div>` : ''}
    </div>`;
        }
        return body;
    }

    const CARD_CSS = `
    .szc{width:${CARD_W}px;box-sizing:border-box;position:relative;overflow:hidden;font-size:15px;line-height:1.6;color:var(--c-tx,#1f2329);background:var(--c-pa,#fff);text-align:left;
     font-family:var(--szf,-apple-system,"SF Pro Text","PingFang SC","Hiragino Sans GB","Noto Sans SC","Noto Sans CJK SC","Microsoft YaHei",system-ui,sans-serif),"Apple Color Emoji","Noto Color Emoji","Segoe UI Emoji";
     -webkit-font-smoothing:antialiased;word-break:break-word;overflow-wrap:anywhere;letter-spacing:0;text-transform:none;text-shadow:none;}
    .szc *{box-sizing:border-box;margin:0;padding:0;border:0;font:inherit;color:inherit;line-height:inherit;text-shadow:none;letter-spacing:inherit;}
    .szc svg{display:inline-block;flex:none;}
    .szc p{margin:0;}
    .szc .xs-avb{display:flex;flex-direction:column;align-items:center;padding:22px 16px 16px;text-align:center;color:var(--c-tx);}
    .szc .xs-avs{display:flex;align-items:center;gap:14px;}
    .szc .xs-av{display:block;width:68px;height:68px;border-radius:50%;overflow:hidden;flex:none;box-shadow:0 0 0 2.5px var(--c-pa),0 0 0 4px var(--c-ac);}
    .szc .xs-av img,.szc .xs-av i{display:block;width:100%;height:100%;object-fit:cover;font-style:normal;text-align:center;line-height:68px;font-size:28px;}
    .szc .xs-avb-m .xs-av{width:54px;height:54px;}.szc .xs-avb-m .xs-av i{line-height:54px;font-size:22px;}
    .szc .xs-avb-s .xs-av{width:42px;height:42px;}.szc .xs-avb-s .xs-av i{line-height:42px;font-size:18px;}
    .szc .xs-avh{font-style:normal;color:var(--c-ac);font-size:16px;}
    .szc .xs-avn{margin-top:12px;font-size:16px;font-weight:600;}
    .szc .xs-avn{display:block!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;}
    .szc .xs-avn .xs-amp{display:inline!important;color:var(--c-ac);margin:0 4px;font-weight:400;}
    .szc .xs-avs .xs-avh{display:inline!important;}
    .szc .xs-avd{margin-top:3px;font-size:12px;color:var(--c-sub);letter-spacing:1px;}
    .szc.xs-noav .ht-who>.ht-av,.szc.xs-noav .x-head>.x-av,.szc.xs-noav .pq-post>.pq-av,.szc.xs-noav .xh-bar>.xh-av,.szc.xs-noav .cu-head>.cu-av,.szc.xs-noav .wy-cover img,.szc.xs-noav .mv-img{display:none!important;}
    .szc b{font-weight:700;}
    .szc img{display:block;width:100%;height:100%;object-fit:cover;max-width:none;}
    .szc .szc-av-i,.szc [class$="av"] i,.szc [class*="av "] i,.szc [class*="-av"] i,.szc [class*="cav"] i{display:flex;width:100%;height:100%;align-items:center;justify-content:center;font-style:normal;font-weight:600;}
    /* 海棠 */
    .szc-ht{background:var(--c-pa);}
    .szc-ht .ht-top{display:flex;align-items:center;gap:8px;padding:12px 18px;background:linear-gradient(180deg,var(--c-bgl),var(--c-bg));border-bottom:1px solid var(--c-bgline);}
    .szc-ht .ht-logo{font-size:13px;font-weight:700;color:var(--c-onac);background:var(--c-ac);border-radius:5px;padding:1px 7px;letter-spacing:1px;}
    .szc-ht .ht-crumb{font-size:12px;color:var(--c-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .szc-ht .ht-page{padding:20px 22px 18px;background:var(--c-pa);}
    .szc-ht .ht-chap{font-size:19px;font-weight:700;text-align:center;color:var(--c-tx);letter-spacing:2px;}
    .szc-ht .ht-who{display:flex;align-items:center;justify-content:center;gap:6px;margin:8px 0 16px;font-size:12px;color:var(--c-sub);}
    .szc-ht .ht-who span{color:var(--c-tx2);font-weight:600;}
    .szc-ht .ht-av{width:36px;height:36px;border-radius:50%;overflow:hidden;flex:none;display:block;}
    .szc-ht .ht-av i{font-size:15px;}
    .szc-ht .ht-av-s{width:20px;height:20px;}
    .szc-ht .ht-av-s i{font-size:10px;}
    .szc-ht .ht-text{font-size:16px;line-height:1.95;color:var(--c-tx);}
    .szc-ht .ht-text p{text-indent:2em;margin-bottom:6px;}
    .szc-ht .ht-note{margin-top:12px;padding:9px 12px;border-radius:8px;background:var(--c-ac06);font-size:13px;color:var(--c-tx2);line-height:1.6;}
    .szc-ht .ht-note b{color:var(--c-acT);margin-right:6px;}
    .szc-ht .ht-src{margin-top:12px;text-align:right;font-size:12.5px;color:var(--c-sub);}
    .szc-ht .ht-cmh{display:flex;align-items:center;gap:6px;padding:12px 18px;border-top:8px solid var(--c-bg);border-bottom:1px solid var(--c-cline);background:var(--c-cm);}
    .szc-ht .ht-cmh b{font-size:15px;}
    .szc-ht .ht-cmh>span{font-size:12px;color:var(--c-sub);}
    .szc-ht .ht-tab{margin-left:auto;display:flex;gap:10px;font-size:12px;}
    .szc-ht .ht-tab i{font-style:normal;color:var(--c-sub);}
    .szc-ht .ht-tab i.on{color:var(--c-acT);font-weight:700;}
    .szc-ht .ht-cms{padding:0 18px;background:var(--c-cm);}
    .szc-ht .ht-c{display:flex;gap:10px;padding:13px 0;border-bottom:1px solid var(--c-cline);}
    .szc-ht .ht-c:last-child{border-bottom:0;}
    .szc-ht .ht-cb{flex:1;min-width:0;}
    .szc-ht .ht-cn{display:flex;align-items:center;gap:5px;font-size:13px;line-height:1.4;}
    .szc-ht .ht-cn b{color:var(--c-tx2);font-weight:600;}
    .szc-ht em{font-style:normal;font-size:10px;line-height:1;padding:2px 4px;border-radius:3px;background:var(--c-ac12);color:var(--c-acT);font-weight:600;margin-left:2px;}
    .szc-ht .ht-hot{font-size:10px;line-height:1;padding:2px 4px;border-radius:3px;border:1px solid var(--c-ac45);color:var(--c-acT);}
    .szc-ht .ht-fl{margin-left:auto;font-size:11px;color:var(--c-sub);}
    .szc-ht .ht-ct{font-size:14.5px;line-height:1.65;margin-top:4px;color:var(--c-tx);}
    .szc-ht .ht-rs{margin-top:8px;background:var(--c-csoft);border-radius:6px;padding:7px 10px;}
    .szc-ht .ht-r{font-size:13px;line-height:1.6;color:var(--c-tx2);padding:2px 0;}
    .szc-ht .ht-r b{color:var(--c-tx2);font-weight:600;}
    .szc-ht .ht-r.au b{color:var(--c-acT);}
    .szc-ht .ht-cf{display:flex;gap:16px;margin-top:7px;font-size:11.5px;color:var(--c-sub);align-items:center;}
    .szc-ht .ht-like{display:flex;align-items:center;gap:3px;margin-left:auto;}
    .szc-ht .ht-like svg{width:13px;height:13px;}
    .szc-ht .ht-foot{text-align:center;font-size:11px;color:var(--c-sub);padding:12px 0 16px;letter-spacing:1px;background:var(--c-bgxl);border-top:1px solid var(--c-line);}
    /* 晋江 */
    .szc-jj{background:var(--c-pa);font-family:var(--szf,"PingFang SC","Hiragino Sans GB","Noto Sans SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif),"Apple Color Emoji","Noto Color Emoji";}
    .szc-jj .jj-top{display:flex;align-items:baseline;gap:8px;padding:11px 16px;background:linear-gradient(180deg,var(--c-bgl),var(--c-bg));border-bottom:2px solid var(--c-ac70);}
    .szc-jj .jj-logo{font-size:17px;font-weight:700;color:var(--c-bgT);letter-spacing:1px;}
    .szc-jj .jj-url{font-size:11px;color:var(--c-sub);}
    .szc-jj .jj-nav{font-size:11.5px;color:var(--c-sub);padding:7px 16px;background:var(--c-bgxl);border-bottom:1px dashed var(--c-bgline);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .szc-jj .jj-page{padding:16px 18px 14px;}
    .szc-jj .jj-book{text-align:center;font-size:13px;color:var(--c-sub);}
    .szc-jj .jj-chap{text-align:center;font-size:20px;font-weight:700;color:var(--c-tx);margin-top:4px;}
    .szc-jj .jj-info{text-align:center;font-size:11px;color:var(--c-sub);margin:6px 0 14px;padding-bottom:10px;border-bottom:1px solid var(--c-line);}
    .szc-jj .jj-text{font-size:16px;line-height:2;color:var(--c-tx);}
    .szc-jj .jj-text p{text-indent:2em;margin-bottom:4px;}
    .szc-jj .jj-say{margin-top:16px;padding:10px 12px;border:1px dashed var(--c-ac70);background:var(--c-ac06);border-radius:4px;font-size:13px;color:var(--c-acT);line-height:1.7;}
    .szc-jj .jj-say-h{font-weight:700;margin-bottom:3px;}
    .szc-jj .jj-btns{display:flex;justify-content:space-between;margin-top:14px;font-size:12.5px;color:var(--c-acT);}
    .szc-jj .jj-btns span{padding:4px 12px;border:1px solid var(--c-ac25);border-radius:3px;background:var(--c-pa);}
    .szc-jj .jj-cmh{display:flex;align-items:baseline;gap:4px;padding:10px 16px;background:var(--c-bgl);border-top:1px solid var(--c-ac25);border-bottom:1px solid var(--c-ac25);}
    .szc-jj .jj-cmh b{font-size:14.5px;color:var(--c-acT);}
    .szc-jj .jj-cmh>span{font-size:11.5px;color:var(--c-sub);}
    .szc-jj .jj-pin{margin-left:auto;color:var(--c-acT) !important;}
    .szc-jj .jj-cms{padding:0 16px;background:var(--c-cm);}
    .szc-jj .jj-c{padding:11px 0;border-bottom:1px dashed var(--c-cline);}
    .szc-jj .jj-c:last-child{border-bottom:0;}
    .szc-jj .jj-cm{font-size:12px;color:var(--c-sub);display:flex;align-items:baseline;gap:2px;flex-wrap:wrap;}
    .szc-jj .jj-no{color:var(--c-acT);font-weight:700;margin-right:4px;}
    .szc-jj .jj-cm b{color:var(--c-link);font-weight:600;}
    .szc-jj .jj-sc{margin-left:auto;color:var(--c-sub);}
    .szc-jj .jj-ct{font-size:14.5px;line-height:1.7;color:var(--c-tx);margin-top:5px;}
    .szc-jj .jj-tg{display:inline-block;font-size:10.5px;line-height:1;padding:3px 5px;border-radius:3px;margin-right:6px;vertical-align:2px;}
    .szc-jj .jj-tg.fen{background:var(--c-ac12);color:var(--c-acT);border:1px solid var(--c-ac25);}
    .szc-jj .jj-au{margin-top:7px;padding:7px 10px;background:var(--c-cac06);border-left:3px solid var(--c-ac70);font-size:13px;line-height:1.6;color:var(--c-acT);}
    .szc-jj .jj-rp{margin-top:6px;padding:6px 10px;background:var(--c-csoft);font-size:13px;line-height:1.6;color:var(--c-tx2);}
    .szc-jj .jj-rp b{color:var(--c-link);font-weight:600;}
    .szc-jj .jj-cf{display:flex;justify-content:space-between;gap:8px;margin-top:6px;font-size:10.5px;color:var(--c-sub);}
    .szc-jj .jj-foot{text-align:center;font-size:11px;color:var(--c-sub);padding:11px 0 14px;background:var(--c-bgxl);border-top:1px solid var(--c-bgline);}
    /* X */
    .szc-x{background:var(--c-pa);color:var(--c-tx);font-family:var(--szf,-apple-system,"SF Pro Text","Segoe UI",Roboto,"PingFang SC","Noto Sans SC","Noto Sans CJK SC",sans-serif),"Apple Color Emoji","Noto Color Emoji";}
    .szc-x .x-top{display:flex;align-items:center;gap:26px;padding:10px 16px;font-size:17px;background:var(--c-bg);}
    .szc-x .x-back{width:20px;height:20px;display:flex;align-items:center;justify-content:center;}
    .szc-x .x-back svg{width:10px;height:17px;}
    .szc-x .x-post{padding:4px 16px 0;border-bottom:1px solid var(--c-line);}
    .szc-x .x-head{display:flex;align-items:center;gap:10px;}
    .szc-x .x-av{width:42px;height:42px;border-radius:50%;overflow:hidden;flex:none;display:block;}
    .szc-x .x-av i{font-size:17px;}
    .szc-x .x-av-r{width:36px;height:36px;}
    .szc-x .x-av-r i{font-size:14px;}
    .szc-x .x-id{flex:1;min-width:0;line-height:1.3;}
    .szc-x .x-id div{display:flex;align-items:center;gap:3px;font-size:15px;}
    .szc-x .x-id b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .szc-x svg{width:16px;height:16px;}
    .szc-x .x-id span{font-size:14px;color:var(--c-sub);}
    .szc-x .x-more{color:var(--c-sub);font-weight:700;letter-spacing:1px;align-self:flex-start;}
    .szc-x .x-text{font-size:17px;line-height:1.5;margin-top:12px;}
    .szc-x .x-text p+p{margin-top:8px;}
    .szc-x .x-time{font-size:14px;color:var(--c-sub);margin:14px 0 12px;}
    .szc-x .x-time b{color:var(--c-tx);}
    .szc-x .x-stats{display:flex;flex-wrap:wrap;gap:4px 16px;padding:11px 0;border-top:1px solid var(--c-line);font-size:14px;color:var(--c-sub);}
    .szc-x .x-stats b{color:var(--c-tx);}
    .szc-x .x-acts{display:flex;justify-content:space-between;padding:10px 6px;border-top:1px solid var(--c-line);color:var(--c-sub);}
    .szc-x .x-acts svg{width:21px;height:21px;}
    .szc-x .x-note{margin:10px 16px 0;padding:9px 12px;border-radius:12px;border:1px solid var(--c-line2);background:var(--c-csoft);font-size:13.5px;color:var(--c-tx2);}
    .szc-x .x-note b{color:var(--c-ac);margin-right:6px;}
    .szc-x .x-end{height:12px;}
    .szc-x .x-cms{padding-bottom:6px;background:var(--c-cm);}
    .szc-x .x-th{border-bottom:1px solid var(--c-cline);padding:2px 0;}
    .szc-x .x-th:last-child{border-bottom:0;}
    .szc-x .x-rp{display:flex;gap:10px;padding:10px 16px;}
    .szc-x .x-rp.sub{position:relative;}
    .szc-x .x-rp.sub::before{content:"";position:absolute;left:33px;top:-6px;height:14px;width:2px;background:var(--c-line2);}
    .szc-x .x-rb{flex:1;min-width:0;}
    .szc-x .x-rh{display:flex;align-items:center;gap:3px;font-size:14.5px;line-height:1.3;}
    .szc-x .x-rh b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:120px;}
    .szc-x .x-rh span{color:var(--c-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;margin-left:2px;}
    .szc-x .x-to{font-size:13.5px;color:var(--c-sub);margin-top:1px;}
    .szc-x .x-to span{color:var(--c-ac);}
    .szc-x .x-rt{font-size:15px;line-height:1.45;margin-top:2px;}
    .szc-x .x-ra{display:flex;justify-content:space-between;margin-top:8px;padding-right:18px;color:var(--c-sub);font-size:12.5px;}
    .szc-x .x-ra span{display:flex;align-items:center;gap:4px;min-width:40px;}
    .szc-x .x-ra svg{width:16px;height:16px;}
    .szc .sz-ver-b{fill:var(--c-ac);}
    .szc .sz-ver-c{fill:var(--c-onac);}
    /* iPhone 备忘录 */
    .szc-nt{background:var(--c-pa);color:var(--c-tx);font-family:var(--szf,-apple-system,"SF Pro Text","SF Pro Display","PingFang SC","Helvetica Neue","Noto Sans SC","Noto Sans CJK SC",sans-serif),"Apple Color Emoji","Noto Color Emoji";}
    .szc-nt .nt-bar{display:flex;align-items:center;justify-content:space-between;padding:12px 14px 6px 8px;color:var(--c-ac);}
    .szc-nt .nt-back{display:flex;align-items:center;gap:5px;font-size:17px;}
    .szc-nt .nt-back svg{width:12px;height:20px;}
    .szc-nt .nt-ic{display:flex;gap:18px;}
    .szc-nt .nt-ic svg{width:23px;height:23px;}
    .szc-nt .nt-date{text-align:center;font-size:12.5px;color:var(--c-sub);padding:4px 0 6px;}
    .szc-nt .nt-page{padding:4px 20px 26px;min-height:300px;}
    .szc-nt .nt-title{font-size:26px;font-weight:700;line-height:1.25;margin-bottom:10px;letter-spacing:.2px;}
    .szc-nt .nt-body{font-size:17px;line-height:1.5;}
    .szc-nt .nt-body p{margin-bottom:9px;}
    .szc-nt .nt-mine{margin-top:16px;color:var(--c-tx2);}
    .szc-nt .nt-tags{margin-top:10px;font-size:16px;color:var(--c-ac);display:flex;flex-wrap:wrap;gap:4px 10px;}
    .szc-nt .nt-src{margin-top:18px;font-size:15px;color:var(--c-sub);}
    .szc-nt .nt-tool{display:flex;justify-content:space-between;padding:12px 26px 16px;color:var(--c-ac);border-top:.5px solid var(--c-line2);background:var(--c-bg);}
    .szc-nt .nt-tool svg{width:24px;height:24px;}
    /* 纸质书页 */
    .szc-bk{background:var(--c-pa);color:var(--c-tx);padding:30px 30px 22px;font-family:var(--szf,"Songti SC","STSong","Noto Serif SC","Noto Serif CJK SC","Source Han Serif SC","SimSun",serif),"Apple Color Emoji","Noto Color Emoji";
     background-image:linear-gradient(90deg,rgba(0,0,0,.035),rgba(0,0,0,0) 14px);}
    .szc-bk .bk-run{text-align:center;font-size:11px;color:var(--c-sub);letter-spacing:3px;margin-bottom:28px;position:relative;}
    .szc-bk .bk-run span{background:var(--c-pa);padding:0 10px;position:relative;}
    .szc-bk .bk-run::before{content:"";position:absolute;left:0;right:0;top:50%;border-top:1px solid var(--c-ac70);}
    .szc-bk .bk-text{font-size:17px;line-height:2.05;text-align:justify;}
    .szc-bk .bk-text p{text-indent:2em;}
    .szc-bk .bk-note{margin-top:18px;padding-left:12px;border-left:2px solid var(--c-ac);font-size:13px;line-height:1.8;color:var(--c-tx2);}
    .szc-bk .bk-src{margin-top:22px;text-align:right;font-size:13.5px;color:var(--c-tx2);letter-spacing:1px;}
    .szc-bk .bk-pg{margin-top:30px;text-align:center;font-size:12px;color:var(--c-sub);letter-spacing:2px;}
    /* 网易云音乐 */
    .szc-wy{background:var(--c-pa);font-family:var(--szf,-apple-system,"PingFang SC","Helvetica Neue","Noto Sans SC","Noto Sans CJK SC",sans-serif),"Apple Color Emoji","Noto Color Emoji";}
    .szc-wy .wy-bar{display:flex;align-items:center;gap:14px;padding:12px 16px;font-size:16.5px;}
    .szc-wy .wy-back svg{width:10px;height:17px;display:block;}
    .szc-wy .wy-song{display:flex;align-items:center;gap:12px;margin:2px 14px 0;padding:12px;border-radius:12px;background:var(--c-bg);}
    .szc-wy .wy-cover{width:52px;height:52px;border-radius:8px;overflow:hidden;flex:none;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,var(--c-ac45),var(--c-ac));color:var(--c-onac);font-size:22px;font-style:normal;}
    .szc-wy .wy-cover i{font-style:normal;}
    .szc-wy .wy-si{flex:1;min-width:0;line-height:1.35;}
    .szc-wy .wy-si b{display:block;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .szc-wy .wy-si small{display:block;font-size:12.5px;color:var(--c-sub);margin-top:3px;}
    .szc-wy .wy-play{width:30px;height:30px;border-radius:50%;border:1.5px solid var(--c-ac);color:var(--c-ac);display:flex;align-items:center;justify-content:center;flex:none;}
    .szc-wy .wy-play svg{width:12px;height:12px;margin-left:2px;}
    .szc-wy .wy-lrc{padding:22px 24px 6px;text-align:center;}
    .szc-wy .wy-lrc p{font-size:15.5px;line-height:2.1;color:var(--c-tx2);}
    .szc-wy .wy-lrc p.on{color:var(--c-tx);font-weight:700;font-size:17px;}
    .szc-wy .wy-note{margin:14px 16px 0;padding:10px 12px;border-radius:10px;background:var(--c-ac06);font-size:13.5px;color:var(--c-tx2);line-height:1.6;}
    .szc-wy .wy-note b{color:var(--c-ac);margin-right:6px;}
    .szc-wy .wy-sec{margin-top:18px;padding:12px 16px 4px;font-size:15px;font-weight:700;border-top:8px solid var(--c-bg);background:var(--c-cm);}
    .szc-wy .wy-cms{padding:0 16px;background:var(--c-cm);}
    .szc-wy .wy-c{display:flex;gap:10px;padding:12px 0;border-bottom:1px solid var(--c-cline);}
    .szc-wy .wy-c:last-child{border-bottom:0;}
    .szc-wy .wy-av{width:34px;height:34px;border-radius:50%;overflow:hidden;flex:none;display:block;}
    .szc-wy .wy-av i{font-size:14px;}
    .szc-wy .wy-cb{flex:1;min-width:0;}
    .szc-wy .wy-ch{display:flex;align-items:flex-start;gap:8px;}
    .szc-wy .wy-cn{flex:1;min-width:0;line-height:1.3;}
    .szc-wy .wy-cn b{display:block;font-size:13px;font-weight:400;color:var(--c-tx2);}
    .szc-wy .wy-cn small{display:block;font-size:10.5px;color:var(--c-sub);margin-top:2px;}
    .szc-wy .wy-like{display:flex;align-items:center;gap:3px;font-size:12px;color:var(--c-sub);}
    .szc-wy .wy-like svg{width:15px;height:15px;}
    .szc-wy .wy-like.on{color:var(--c-ac);}
    .szc-wy .wy-ct{font-size:14.5px;line-height:1.65;margin-top:6px;color:var(--c-tx);}
    .szc-wy .wy-rs{margin-top:8px;padding:7px 10px;border-radius:6px;background:var(--c-csoft);font-size:13px;line-height:1.6;color:var(--c-tx2);}
    .szc-wy .wy-rs b{color:var(--c-link);font-weight:400;}
    .szc-wy .wy-rs span{display:block;color:var(--c-link);font-size:12px;margin-top:2px;}
    .szc-wy .wy-foot{text-align:center;font-size:11px;color:var(--c-sub);padding:14px 0 16px;letter-spacing:1px;}
    /* 微信朋友圈 */
    .szc-pq{background:var(--c-pa);font-family:var(--szf,-apple-system,"PingFang SC","Helvetica Neue","Noto Sans SC","Noto Sans CJK SC",sans-serif),"Apple Color Emoji","Noto Color Emoji";}
    .szc-pq .pq-bar{display:flex;align-items:center;padding:11px 14px;background:var(--c-bg);font-size:16.5px;}
    .szc-pq .pq-bar b{flex:1;text-align:center;font-weight:600;}
    .szc-pq .pq-back svg{width:10px;height:17px;display:block;}
    .szc-pq .pq-more{font-weight:700;letter-spacing:1px;}
    .szc-pq .pq-post{display:flex;gap:10px;padding:16px 14px 18px;}
    .szc-pq .pq-av{width:42px;height:42px;border-radius:5px;overflow:hidden;flex:none;display:block;}
    .szc-pq .pq-av i{font-size:17px;}
    .szc-pq .pq-main{flex:1;min-width:0;}
    .szc-pq .pq-nick{font-size:15.5px;font-weight:600;color:var(--c-ac);line-height:1.3;}
    .szc-pq .pq-text{font-size:15.5px;line-height:1.55;margin-top:4px;color:var(--c-tx);}
    .szc-pq .pq-text p+p{margin-top:6px;}
    .szc-pq .pq-meta{display:flex;align-items:center;justify-content:space-between;margin-top:10px;font-size:12.5px;color:var(--c-sub);}
    .szc-pq .pq-op{display:flex;gap:4px;align-items:center;padding:5px 8px;border-radius:4px;background:var(--c-cm);}
    .szc-pq .pq-op i{width:4px;height:4px;border-radius:50%;background:var(--c-ac);display:block;}
    .szc-pq .pq-box{position:relative;margin-top:10px;border-radius:4px;background:var(--c-cm);font-size:14px;line-height:1.55;}
    .szc-pq .pq-box::before{content:"";position:absolute;left:12px;top:-12px;border:6px solid transparent;border-bottom-color:var(--c-cm);}
    .szc-pq .pq-likes{display:flex;gap:6px;padding:6px 10px;color:var(--c-ac);font-weight:600;border-bottom:.5px solid var(--c-cline);}
    .szc-pq .pq-likes svg{width:14px;height:14px;margin-top:3px;}
    .szc-pq .pq-cms{padding:5px 10px 7px;color:var(--c-tx);}
    .szc-pq .pq-cms p{padding:1px 0;}
    .szc-pq .pq-cms b{color:var(--c-ac);font-weight:600;}
    /* 小红书 */
    .szc-xh{background:var(--c-pa);font-family:var(--szf,-apple-system,"PingFang SC","Helvetica Neue","Noto Sans SC","Noto Sans CJK SC",sans-serif),"Apple Color Emoji","Noto Color Emoji";}
    .szc-xh .xh-bar{display:flex;align-items:center;gap:9px;padding:10px 14px;font-size:15px;}
    .szc-xh .xh-back svg{width:10px;height:17px;display:block;}
    .szc-xh .xh-av{width:32px;height:32px;border-radius:50%;overflow:hidden;flex:none;display:block;}
    .szc-xh .xh-av i{font-size:13px;}
    .szc-xh .xh-bar b{flex:1;min-width:0;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .szc-xh .xh-follow{font-size:13px;color:var(--c-ac);border:1px solid var(--c-ac);border-radius:99px;padding:3px 14px;line-height:1.3;}
    .szc-xh .xh-share svg{width:21px;height:21px;display:block;}
    .szc-xh .xh-cover{min-height:300px;display:flex;flex-direction:column;justify-content:center;padding:40px 30px 28px;background:var(--c-bg);}
    .szc-xh .xh-cq{font-size:19px;line-height:1.75;font-weight:600;color:var(--c-tx);}
    .szc-xh .xh-cq.lg{font-size:23px;}
    .szc-xh .xh-cq.sm{font-size:16px;font-weight:500;}
    .szc-xh .xh-cq p+p{margin-top:10px;}
    .szc-xh .xh-cs{margin-top:22px;text-align:right;font-size:13px;color:var(--c-tx2);}
    .szc-xh .xh-dots{display:flex;justify-content:center;gap:5px;padding:10px 0 2px;}
    .szc-xh .xh-dots i{width:5px;height:5px;border-radius:50%;background:var(--c-line2);display:block;}
    .szc-xh .xh-dots i.on{background:var(--c-ac);}
    .szc-xh .xh-body{padding:8px 16px 14px;}
    .szc-xh .xh-title{font-size:17px;font-weight:700;line-height:1.45;}
    .szc-xh .xh-desc{font-size:15px;line-height:1.65;margin-top:8px;color:var(--c-tx);}
    .szc-xh .xh-tags{display:flex;flex-wrap:wrap;gap:2px 8px;margin-top:6px;font-size:15px;color:var(--c-link);}
    .szc-xh .xh-date{margin-top:10px;font-size:12px;color:var(--c-sub);}
    .szc-xh .xh-cmh{margin:0 16px;padding:12px 0 4px;border-top:1px solid var(--c-line);font-size:13px;color:var(--c-tx2);}
    .szc-xh .xh-cms{padding:0 16px 6px;background:var(--c-cm);}
    .szc-xh .xh-c{display:flex;gap:9px;padding:9px 0;}
    .szc-xh .xh-c.sub{padding:4px 0 6px 41px;}
    .szc-xh .xh-cav{width:32px;height:32px;border-radius:50%;overflow:hidden;flex:none;display:block;}
    .szc-xh .xh-c.sub .xh-cav{width:22px;height:22px;}
    .szc-xh .xh-cav i{font-size:13px;}
    .szc-xh .xh-c.sub .xh-cav i{font-size:10px;}
    .szc-xh .xh-cb{flex:1;min-width:0;}
    .szc-xh .xh-cn{font-size:13px;color:var(--c-sub);display:flex;align-items:center;gap:4px;}
    .szc-xh .xh-cn em{font-style:normal;font-size:10px;line-height:1;padding:2px 5px;border-radius:99px;background:var(--c-ac12);color:var(--c-ac);}
    .szc-xh .xh-ct{font-size:14.5px;line-height:1.55;margin-top:2px;color:var(--c-tx);}
    .szc-xh .xh-cf{font-size:12px;color:var(--c-sub);margin-top:4px;}
    .szc-xh .xh-cf span{margin-left:12px;color:var(--c-tx2);}
    .szc-xh .xh-cl{display:flex;flex-direction:column;align-items:center;color:var(--c-sub);font-size:11px;padding-top:2px;}
    .szc-xh .xh-cl svg{width:15px;height:15px;}
    .szc-xh .xh-foot{display:flex;align-items:center;gap:14px;padding:10px 14px 14px;border-top:1px solid var(--c-line);font-size:13px;color:var(--c-tx2);}
    .szc-xh .xh-foot span{display:flex;align-items:center;gap:3px;}
    .szc-xh .xh-foot svg{width:20px;height:20px;}
    .szc-xh .xh-in{flex:1;min-width:0;padding:7px 12px;border-radius:99px;background:var(--c-line);color:var(--c-sub) !important;gap:5px !important;}
    .szc-xh .xh-in svg{width:14px;height:14px;}
    /* 微信读书 */
    .szc-wd{background:var(--c-pa);font-family:var(--szf,"Songti SC","STSong","Noto Serif SC","Noto Serif CJK SC","Source Han Serif SC",serif),"Apple Color Emoji","Noto Color Emoji";}
    .szc-wd .wd-bar{display:flex;justify-content:space-between;gap:10px;padding:14px 22px 4px;font-size:11.5px;color:var(--c-sub);font-family:-apple-system,"PingFang SC","Noto Sans SC",sans-serif;}
    .szc-wd .wd-bar span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .szc-wd .wd-page{padding:18px 24px 18px;}
    .szc-wd .wd-text{font-size:17.5px;line-height:2.1;color:var(--c-tx);text-align:justify;}
    .szc-wd .wd-text p{text-indent:2em;}
    .szc-wd .wd-ul{text-decoration:underline wavy var(--c-ac);text-decoration-thickness:1.5px;text-underline-offset:6px;-webkit-text-decoration:underline wavy var(--c-ac);}
    .szc-wd .wd-cnt{margin-top:8px;text-align:right;font-size:11.5px;color:var(--c-ac);font-family:-apple-system,"PingFang SC","Noto Sans SC",sans-serif;}
    .szc-wd .wd-mine{margin-top:14px;padding:10px 12px;border-radius:8px;background:var(--c-ac06);font-size:14px;line-height:1.7;color:var(--c-tx);font-family:-apple-system,"PingFang SC","Noto Sans SC",sans-serif;}
    .szc-wd .wd-mh{display:flex;align-items:center;gap:4px;font-size:12px;color:var(--c-ac);margin-bottom:3px;}
    .szc-wd .wd-mh svg{width:13px;height:13px;}
    .szc-wd .wd-cms{background:var(--c-cm);border-top:8px solid var(--c-bg);padding:4px 18px 4px;font-family:-apple-system,"PingFang SC","Noto Sans SC",sans-serif;}
    .szc-wd .wd-cmh{display:flex;align-items:baseline;gap:6px;padding:10px 0 4px;}
    .szc-wd .wd-cmh b{font-size:15px;}
    .szc-wd .wd-cmh span{font-size:12px;color:var(--c-sub);}
    .szc-wd .wd-c{display:flex;gap:10px;padding:11px 0;border-bottom:1px solid var(--c-cline);}
    .szc-wd .wd-c:last-child{border-bottom:0;}
    .szc-wd .wd-av{width:30px;height:30px;border-radius:50%;overflow:hidden;flex:none;display:block;}
    .szc-wd .wd-av i{font-size:12px;}
    .szc-wd .wd-cb{flex:1;min-width:0;}
    .szc-wd .wd-cn{display:flex;align-items:baseline;justify-content:space-between;gap:8px;line-height:1.3;}
    .szc-wd .wd-cn b{font-size:13px;font-weight:500;color:var(--c-tx2);}
    .szc-wd .wd-cn small{font-size:11px;color:var(--c-sub);}
    .szc-wd .wd-ct{font-size:14.5px;line-height:1.7;margin-top:5px;color:var(--c-tx);}
    .szc-wd .wd-rs{margin-top:7px;padding:7px 10px;border-radius:6px;background:var(--c-csoft);font-size:13px;line-height:1.6;color:var(--c-tx2);}
    .szc-wd .wd-rs b{font-weight:500;color:var(--c-tx);}
    .szc-wd .wd-cf{display:flex;justify-content:flex-end;gap:16px;margin-top:6px;font-size:12px;color:var(--c-sub);}
    .szc-wd .wd-cf span{display:flex;align-items:center;gap:3px;}
    .szc-wd .wd-cf svg{width:14px;height:14px;}
    .szc-wd .wd-book{display:flex;align-items:center;gap:12px;padding:14px 18px 16px;background:var(--c-bg);font-family:-apple-system,"PingFang SC","Noto Sans SC",sans-serif;}
    .szc-wd .wd-cover{width:40px;height:56px;border-radius:3px;flex:none;display:flex;align-items:center;justify-content:center;padding:4px;text-align:center;background:linear-gradient(160deg,var(--c-ac70),var(--c-ac));color:var(--c-onac);box-shadow:0 2px 6px rgba(0,0,0,.15);}
    .szc-wd .wd-cover b{font-size:9px;line-height:1.25;font-weight:600;}
    .szc-wd .wd-bi{flex:1;min-width:0;line-height:1.35;}
    .szc-wd .wd-bi b{display:block;font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .szc-wd .wd-bi small{display:block;font-size:12px;color:var(--c-sub);margin-top:3px;}
    .szc-wd .wd-read{font-size:12.5px;color:var(--c-onac);background:var(--c-ac);border-radius:99px;padding:4px 14px;}
    /* 电影字幕 */
    .szc-mv{background:var(--c-pa);color:var(--c-tx);font-family:var(--szf,-apple-system,"PingFang SC","Helvetica Neue","Noto Sans SC","Noto Sans CJK SC",sans-serif),"Apple Color Emoji","Noto Color Emoji";}
    .szc-mv .mv-frame{position:relative;height:214px;overflow:hidden;border-top:14px solid var(--c-pa);border-bottom:0;}
    .szc-mv .mv-strip{position:relative;height:50px;overflow:hidden;border-top:1px solid var(--c-pa);}
    .szc-mv .mv-scene{position:absolute;left:0;right:0;bottom:0;height:200px;overflow:hidden;background:radial-gradient(ellipse at 28% 30%,var(--c-ac) 0,transparent 55%),radial-gradient(ellipse at 80% 75%,var(--c-bgac) 0,transparent 60%),linear-gradient(170deg,var(--c-bg),var(--c-pa));}
    .szc-mv .mv-img{position:absolute;left:-10%;top:-10%;width:120%;height:120%;opacity:.5;filter:blur(16px) saturate(1.15);}
    .szc-mv .mv-glow{position:absolute;inset:0;background:radial-gradient(ellipse at 30% 32%,rgba(255,255,255,.12),transparent 50%);}
    .szc-mv .mv-vig{position:absolute;inset:0;background:radial-gradient(ellipse at center,transparent 45%,rgba(0,0,0,.55) 100%);}
    .szc-mv .mv-sub{position:absolute;left:10px;right:10px;bottom:12px;text-align:center;font-size:17px;line-height:1.35;font-weight:600;color:var(--c-tx);letter-spacing:.5px;
     text-shadow:1px 1px 0 var(--c-stroke),-1px -1px 0 var(--c-stroke),1px -1px 0 var(--c-stroke),-1px 1px 0 var(--c-stroke),0 1px 0 var(--c-stroke),0 -1px 0 var(--c-stroke),1px 0 0 var(--c-stroke),-1px 0 0 var(--c-stroke),0 0 6px rgba(0,0,0,.45);}
    .szc-mv .mv-strip .mv-sub{bottom:12px;}
    .szc-mv .mv-dm{position:absolute;inset:0;overflow:hidden;}
    .szc-mv .mv-dm span{position:absolute;white-space:nowrap;font-size:13.5px;line-height:1.2;color:var(--c-tx);opacity:.92;text-shadow:0 0 2px var(--c-stroke),0 0 1px var(--c-stroke);}
    .szc-mv .mv-dm span.hl{color:var(--c-ac);}
    .szc-mv .mv-cap{display:flex;justify-content:space-between;gap:10px;padding:12px 14px 4px;border-top:14px solid var(--c-pa);font-size:11.5px;color:var(--c-sub);letter-spacing:1px;}
    .szc-mv .mv-cap span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .szc-mv .mv-note{margin:6px 14px 0;padding:8px 0 0;border-top:1px solid var(--c-line2);font-size:13px;color:var(--c-sub);line-height:1.6;}
    .szc-mv::after{content:"";display:block;height:14px;}
    /* 手写信纸 */
    .szc-lt{background:var(--c-bg);padding:18px;font-family:"LXGW WenKai","LXGW WenKai Screen","霞鹜文楷","Kaiti SC","STKaiti","KaiTi","楷体","BiauKai","Xingkai SC","Ma Shan Zheng","Noto Serif SC",cursive,serif;}
    .szc-lt .lt-paper{position:relative;background-color:var(--c-pa);padding:32px 22px 32px 46px;border-radius:3px;box-shadow:0 2px 10px rgba(0,0,0,.12);
     background-image:repeating-linear-gradient(180deg,transparent 0,transparent 31px,var(--c-ac) 31px,var(--c-ac) 32px);background-origin:content-box;background-clip:content-box;color:var(--c-tx);}
    .szc-lt .lt-paper::before{content:"";position:absolute;top:0;bottom:0;left:34px;border-left:1px solid var(--c-ac45);}
    .szc-lt .lt-paper::after{content:"";position:absolute;top:0;bottom:0;left:37px;border-left:1px solid var(--c-ac45);}
    .szc-lt .lt-to,.szc-lt .lt-text p,.szc-lt .lt-ps,.szc-lt .lt-sign p{font-size:18px;line-height:32px;}
    .szc-lt .lt-text p{text-indent:2em;}
    .szc-lt .lt-ps{color:var(--c-tx2);font-size:16px;}
    .szc-lt .lt-sign{text-align:right;margin-top:32px;}
    .szc-lt .lt-sign p:last-child{color:var(--c-sub);font-size:15.5px;}
    /* 豆包 */
    .szc-db{background:var(--c-bg);font-family:var(--szf,-apple-system,"PingFang SC","Helvetica Neue","Noto Sans SC","Noto Sans CJK SC",sans-serif),"Apple Color Emoji","Noto Color Emoji";}
    .szc-db .db-bar{display:flex;align-items:center;gap:9px;padding:10px 14px;background:var(--c-bg);}
    .szc-db .db-back svg{width:10px;height:17px;display:block;}
    .szc-db .db-logo{width:32px;height:32px;border-radius:50%;overflow:hidden;flex:none;display:block;}
    .szc-db .db-logo svg{width:32px;height:32px;display:block;}
    .szc-db .db-id{flex:1;min-width:0;line-height:1.2;}
    .szc-db .db-id b{display:block;font-size:15.5px;}
    .szc-db .db-id small{display:block;font-size:10.5px;color:var(--c-sub);margin-top:2px;}
    .szc-db .db-ic{display:flex;gap:16px;color:var(--c-tx);}
    .szc-db .db-ic svg{width:21px;height:21px;}
    .szc-db .db-chat{padding:8px 14px 14px;}
    .szc-db .db-u{display:flex;justify-content:flex-end;padding-left:42px;}
    .szc-db .db-ub{background:var(--c-ub);color:var(--c-ubT);border-radius:16px 16px 4px 16px;padding:10px 13px;font-size:15px;line-height:1.55;max-width:100%;}
    .szc-db .db-quote{padding:2px 0 2px 9px;border-left:3px solid var(--c-ubL);color:var(--c-ubT);opacity:.92;font-size:14px;line-height:1.6;}
    .szc-db .db-quote b{display:block;font-size:12px;opacity:.75;font-weight:600;}
    .szc-db .db-quote p+p{margin-top:4px;}
    .szc-db .db-ask{margin-top:7px;}
    .szc-db .db-a{margin-top:16px;font-size:15.5px;line-height:1.75;color:var(--c-tx);}
    .szc-db .db-a p+p{margin-top:9px;}
    .szc-db .db-a b{font-weight:700;}
    .szc-db .db-acts{display:flex;gap:18px;margin-top:10px;color:var(--c-sub);}
    .szc-db .db-acts svg{width:17px;height:17px;}
    .szc-db .db-sg{display:flex;flex-direction:column;align-items:flex-start;gap:8px;margin-top:14px;}
    .szc-db .db-sg span{display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:7px 12px;border-radius:12px;background:var(--c-pa);border:1px solid var(--c-line);font-size:13.5px;line-height:1.4;color:var(--c-tx);}
    .szc-db .db-sg i{font-style:normal;color:var(--c-sub);}
    .szc-db .db-in{display:flex;align-items:center;gap:10px;margin:0 12px 14px;padding:9px 12px;border-radius:22px;background:var(--c-pa);border:1px solid var(--c-line);color:var(--c-tx2);box-shadow:0 2px 8px rgba(0,0,0,.04);}
    .szc-db .db-in svg{width:21px;height:21px;display:block;}
    .szc-db .db-in-t{flex:1;font-size:14px;color:var(--c-sub);}
    /* 自定义 */
    .szc-cu{background:var(--c-bg);padding:18px;font-size:var(--c-fs,16px);}
    .szc-cu .cu-card{background:var(--c-pa);border-radius:var(--c-r,16px);padding:20px 20px 18px;position:relative;box-shadow:0 1px 3px rgba(0,0,0,.05);}
    .szc-cu .cu-head{display:flex;align-items:center;gap:10px;margin-bottom:12px;}
    .szc-cu .cu-av{width:38px;height:38px;border-radius:50%;overflow:hidden;flex:none;display:block;}
    .szc-cu .cu-av i{font-size:15px;}
    .szc-cu .cu-id{min-width:0;line-height:1.3;}
    .szc-cu .cu-id b{display:block;font-size:15px;color:var(--c-tx);}
    .szc-cu .cu-id small{display:block;font-size:12px;color:var(--c-sub);margin-top:2px;}
    .szc-cu .cu-q{font-family:Georgia,"Times New Roman",serif;font-size:46px;line-height:.9;height:24px;color:var(--c-ac);font-weight:700;}
    .szc-cu .cu-text{font-size:1em;line-height:1.85;color:var(--c-tx);}
    .szc-cu .cu-text p+p{margin-top:.6em;}
    .szc-cu .cu-note{margin-top:14px;padding:9px 12px;border-radius:calc(var(--c-r,16px) * .6);background:var(--c-ac06);font-size:13.5px;line-height:1.6;color:var(--c-tx2);}
    .szc-cu .cu-src{margin-top:14px;text-align:right;font-size:12.5px;color:var(--c-sub);}
    .szc-cu .cu-cms{margin-top:12px;background:var(--c-cm);border-radius:var(--c-r,16px);padding:12px 16px 6px;}
    .szc-cu .cu-cmh{font-size:13px;font-weight:600;color:var(--c-acT);padding-bottom:4px;}
    .szc-cu .cu-c{display:flex;gap:9px;padding:9px 0;border-top:1px solid var(--c-cline);}
    .szc-cu .cu-cmh+.cu-c{border-top:0;}
    .szc-cu .cu-cav{width:28px;height:28px;border-radius:50%;overflow:hidden;flex:none;display:block;}
    .szc-cu .cu-cav i{font-size:12px;}
    .szc-cu .cu-cb{flex:1;min-width:0;}
    .szc-cu .cu-cn{display:flex;align-items:center;gap:5px;font-size:12.5px;line-height:1.3;}
    .szc-cu .cu-cn b{color:var(--c-tx2);font-weight:600;}
    .szc-cu .cu-cn small{margin-left:auto;color:var(--c-sub);font-size:11.5px;}
    .szc-cu em{font-style:normal;font-size:10px;line-height:1;padding:2px 5px;border-radius:99px;background:var(--c-ac12);color:var(--c-acT);font-weight:600;}
    .szc-cu .cu-ct{font-size:14px;line-height:1.6;margin-top:3px;color:var(--c-tx);}
    .szc-cu .cu-rs{margin-top:6px;padding:2px 0 2px 10px;border-left:2px solid var(--c-ac25);font-size:13px;line-height:1.6;color:var(--c-tx2);}
    .szc-cu .cu-rs b{font-weight:600;}
    `;
    async function toDataUrl(src, size = 160) {
        if (!src) return '';
        if (src.startsWith('data:') && src.length < 120000) return src;
        try {
            const img = new Image(); img.crossOrigin = 'anonymous';
            await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
            const w = img.naturalWidth, h = img.naturalHeight; const s = Math.min(w, h);
            const cv = document.createElement('canvas'); cv.width = size; cv.height = size;
            cv.getContext('2d').drawImage(img, (w - s) / 2, Math.max(0, (h - s) / 2 - (h > w ? (h - s) * 0.3 : 0)), s, s, 0, 0, size, size);
            return cv.toDataURL('image/jpeg', 0.88);
        } catch (e) {
            try { const b = await (await fetch(src)).blob(); return await blobToDataUrl(b); } catch (x) { return ''; }
        }
    }
    function blobToDataUrl(b) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); }); }
    function mesInfo(mesEl) {
        const c = ctx();
        const mesId = Number(mesEl.getAttribute('mesid'));
        const m = Array.isArray(c.chat) && Number.isFinite(mesId) ? c.chat[mesId] : null;
        const isUser = m ? !!m.is_user : mesEl.getAttribute('is_user') === 'true';
        const name = m?.name || mesEl.getAttribute('ch_name') || mesEl.querySelector('.name_text')?.textContent?.trim() || (isUser ? userName() : charNameFallback());
        const av = mesEl.querySelector('.avatar img, .mesAvatarWrapper img')?.getAttribute('src') || '';
        const ct = chatTitle();
        return { mesId: Number.isFinite(mesId) ? mesId : null, isUser, charName: name, avatarSrc: av, chatId: ct.id, chatName: ct.name, saidAt: parseSendDate(m) || Date.now() };
    }
    function famNames(stack) { return String(stack).split(',').map(x => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean); }
    async function fontFaceCss(stack) {
        const want = new Set(famNames(stack).map(x => x.toLowerCase())); if (!want.size) return '';
        const rules = [];
        const walk = list => { for (const r of list) { try { if (r.type === 5 /* FONT_FACE */) { const f = r.style.getPropertyValue('font-family').trim().replace(/^["']|["']$/g, '').toLowerCase(); if (want.has(f)) rules.push(r.cssText); } else if (r.cssRules) walk(r.cssRules); } catch (e) { /* */ } } };
        for (const sh of Array.from(document.styleSheets)) {
            let list = null; try { list = sh.cssRules; } catch (e) { list = null; }
            if (list) walk(list);
            else if (sh.href && /font/i.test(sh.href) && !/awesome|icon/i.test(sh.href)) { // 跨域字体样式表（如 Google Fonts），直接拉文本
                try { const txt = await (await fetch(sh.href)).text(); (txt.match(/@font-face\s*{[^}]*}/g) || []).forEach(b => { const m = b.match(/font-family:\s*['"]?([^;'"]+)/); if (m && want.has(m[1].trim().toLowerCase())) rules.push(b.replace(/url\((['"]?)(?!data:|https?:|blob:)([^'")]+)\1\)/g, (a, q, u) => `url("${new URL(u, sh.href).href}")`)); }); } catch (e) { /* */ }
            }
        }
        let total = 0; const out = [];
        for (let css of rules.slice(0, 60)) {
            const urls = [...css.matchAll(/url\((['"]?)([^'")]+)\1\)/g)].map(m => m[2]).filter(u => !u.startsWith('data:'));
            for (const u of urls) {
                try {
                    const b = await (await fetch(u)).blob(); total += b.size; if (total > 30e6) throw new Error('big');
                    css = css.split(u).join(await blobToDataUrl(b));
                } catch (e) { if (e.message === 'big') { toast('字体文件太大，图片中改用系统字体', 'warning'); return ''; } }
            }
            out.push(css);
        }
        return out.join('\n');
    }
    async function fontFaceCss(stack) {
        const want = new Set(famNames(stack).map(x => x.toLowerCase())); if (!want.size) return '';
        const rules = [];
        const walk = list => { for (const r of list) { try { if (r.type === 5 /* FONT_FACE */) { const f = r.style.getPropertyValue('font-family').trim().replace(/^["']|["']$/g, '').toLowerCase(); if (want.has(f)) rules.push(r.cssText); } else if (r.cssRules) walk(r.cssRules); } catch (e) { /* */ } } };
        for (const sh of Array.from(document.styleSheets)) {
            let list = null; try { list = sh.cssRules; } catch (e) { list = null; }
            if (list) walk(list);
            else if (sh.href && /font/i.test(sh.href) && !/awesome|icon/i.test(sh.href)) { // 跨域字体样式表（如 Google Fonts），直接拉文本
                try { const txt = await (await fetch(sh.href)).text(); (txt.match(/@font-face\s*{[^}]*}/g) || []).forEach(b => { const m = b.match(/font-family:\s*['"]?([^;'"]+)/); if (m && want.has(m[1].trim().toLowerCase())) rules.push(b.replace(/url\((['"]?)(?!data:|https?:|blob:)([^'")]+)\1\)/g, (a, q, u) => `url("${new URL(u, sh.href).href}")`)); }); } catch (e) { /* */ }
            }
        }
        let total = 0; const out = [];
        for (let css of rules.slice(0, 60)) {
            const urls = [...css.matchAll(/url\((['"]?)([^'")]+)\1\)/g)].map(m => m[2]).filter(u => !u.startsWith('data:'));
            for (const u of urls) {
                try {
                    const b = await (await fetch(u)).blob(); total += b.size; if (total > 30e6) throw new Error('big');
                    css = css.split(u).join(await blobToDataUrl(b));
                } catch (e) { if (e.message === 'big') { toast('字体文件太大，图片中改用系统字体', 'warning'); return ''; } }
            }
            out.push(css);
        }
        return out.join('\n');
    }
    async function inlineImages(node) {
        for (const img of node.querySelectorAll('img')) {
            const s = img.getAttribute('src') || '';
            if (s && !s.startsWith('data:')) { const d = await toDataUrl(s, 200); if (d) img.setAttribute('src', d); else img.removeAttribute('src'); }
        }
    }

    /* ===== 把统计数据装进书摘的卡片 ===== */
    const WHO = [['b', '两个'], ['c', '只有角色'], ['u', '只有我'], ['no', '不要']];
    function bookTitle(ex) { return ex.book; }
    function chapterNo(ex) { return ex.ch; }
    function userName() { return ctx().name1 || '我'; }
    function globalFont() { try { return getComputedStyle(document.documentElement).getPropertyValue('--gf-family').trim(); } catch (e) { return ''; } }
    function cardFontStyle() { const f = globalFont(); return f ? `--szf:${f};` : ''; }
    function userAvatar() {
        const img = document.querySelector('#chat .mes[is_user="true"] .avatar img') || document.querySelector('#user_avatar_block .avatar.selected img');
        return img?.getAttribute('src') || '';
    }
    const charAvatarUrl = c => `/thumbnail?type=avatar&file=${encodeURIComponent(c.avatar)}`;
    const clip = (t, n = 80) => { const s = String(t || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(); return Array.from(s).length > n ? Array.from(s).slice(0, n).join('') + '…' : (s || '……'); };
    function exOf(c, st, tplId) {
        const s = S(), avC = s.avC !== false, avU = s.avU !== false;
        const char = nameOf(c), user = userName(), days = knowDays(st.first);
        const cAvUrl = charAvatarUrl(c), uAvUrl = userAvatar();
        const mainAv = avC ? cAvUrl : '';
        const meAv = avU ? uAvUrl : '';
        const topH = st.hours.indexOf(Math.max(...st.hours));
        const live = S().live[c.avatar] || 0;
        const firstCn = fmt(st.first, 'cnt'), lastCn = fmt(st.last, 'cnt');
        const ex = {
            id: c.avatar, charName: char, charAvatar: mainAv, cAv: cAvUrl, uAv: uAvUrl, user, days, saidAt: st.first, savedAt: Date.now(),
            book: `${char}与${user}`, ch: days, title: `认识${char}的第 ${days} 天`, to: user,
            tags: ['相识时光', `第${days}天`],
            text: `认识第 ${days} 天。\n从 ${firstCn} 第一次说话到今天，我们一共聊了 ${dur(st.est)}。\n${big(st.total)} 条消息，${big(st.words)} 字，聊过 ${st.days} 天。`,
            note: `最常在 ${topH} 点见面，最长连续聊了 ${st.streak} 天。`,
            xhs: { title: `认识${char}的第 ${days} 天`, topics: ['相识时光', `第${days}天`, char] },
            cms: [
                { nick: char, author: true, av: cAvUrl, text: clip(st.firstTa), likes: st.ta, replies: st.firstMe ? [{ nick: user, av: meAv, text: clip(st.firstMe) }] : [] },
                { nick: '一共聊了', text: `${dur(st.est)}，一共 ${st.sessions} 次`, likes: st.sessions, replies: [] },
                { nick: '说过的话', text: `你 ${big(st.me)} 条，TA ${big(st.ta)} 条，一共 ${big(st.words)} 字`, likes: st.total, replies: [] },
                { nick: '在一起的日子', text: `聊过 ${st.days} 天，最长连续 ${st.streak} 天`, likes: st.days, replies: [] },
                { nick: '最常见面', text: `${topH}:00 前后`, likes: st.hours[topH], replies: [] },
                { nick: '真正陪着', text: live ? dur(live) : '从装上插件那天起记', likes: 0, replies: [] },
                { nick: '上一次', text: `${lastCn}（${ago(st.last)}）`, likes: 0, replies: [] },
            ],
        };
        if (tplId === 'doubao') {
            ex.note = `我和${char}认识多久了？`;
            ex.cms = [
                { nick: '豆包', text: `你和 **${char}** 已经认识 **${days} 天**了。\n从 ${firstCn} 第一次说话起，一共聊了 **${dur(st.est)}**，${big(st.total)} 条消息、${big(st.words)} 字。\n你们聊过 ${st.days} 天，最长连续 ${st.streak} 天，最常在 ${topH} 点找 TA。`, likes: 0, replies: [] },
                { nick: '追问', text: 'TA 第一句话说了什么？', replies: [] },
                { nick: '追问', text: '哪段时间聊得最多？', replies: [] },
                { nick: '追问', text: '帮我写一段纪念日的话', replies: [] },
            ];
        }
        return ex;
    }

    /* ===== 卡片样式、出图 ===== */
    function injectCardCss() { if (document.getElementById('xs-card-css')) return; const st = document.createElement('style'); st.id = 'xs-card-css'; st.textContent = CARD_CSS; document.head.appendChild(st); }
    // 每套卡片都加一排大头像（角色 / 我，各自能关）
    const AV_AT = { haitang: ['.ht-top', 'after'], jjwxc: ['.jj-nav', 'after'], x: ['.x-top', 'after'], notes: ['.nt-bar', 'after'], wyy: ['.wy-bar', 'after'], pyq: ['.pq-bar', 'after'], xhs: ['.xh-bar', 'after'], wxds: ['.wd-bar', 'after'], doubao: ['.db-bar', 'after'], letter: ['.lt-paper', 'in'], custom: ['.cu-card', 'in'] };
    function avBand(ex) {
        const s = S(), avC = s.avC !== false, avU = s.avU !== false;
        if (!avC && !avU) return '';
        const one = (n, u) => cAv(n, u, 'xs-av');
        const names = [avC ? esc(ex.charName) : '', avU ? esc(ex.user) : ''].filter(Boolean).join(' <span class="xs-amp">&amp;</span> ');
        return `<div class="xs-avb xs-avb-${s.avSize || 'l'}"><div class="xs-avs">${avC ? one(ex.charName, ex.cAv) : ''}${avC && avU ? '<i class="xs-avh">♡</i>' : ''}${avU ? one(ex.user, ex.uAv) : ''}</div><div class="xs-avn">${names}</div><div class="xs-avd">相识第 ${ex.days} 天</div></div>`;
    }
    function cardHtml(ex, tplId) {
        const t = document.createElement('template'); t.innerHTML = renderCard(ex, tplId).trim();
        const card = t.content.firstElementChild;
        if (S().avC === false) card.classList.add('xs-noav');
        const band = avBand(ex);
        if (band) {
            const at = AV_AT[tplId], el = at && card.querySelector(at[0]);
            if (el && at[1] === 'after') el.insertAdjacentHTML('afterend', band);
            else (el || card).insertAdjacentHTML('afterbegin', band);
        }
        return card.outerHTML;
    }
    async function cardToPng(ex, tplId) {
        injectCardCss();
        const host = document.createElement('div');
        host.style.cssText = `position:fixed;left:-99999px;top:0;width:${CARD_W}px;pointer-events:none`;
        host.innerHTML = cardHtml(ex, tplId);
        const card = host.firstElementChild; card.setAttribute('style', cardStyle(tplId));
        document.body.appendChild(host);
        try {
            await inlineImages(card);
            await Promise.all(Array.from(card.querySelectorAll('img')).map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
            try { await document.fonts.ready; } catch (e) { }
            const h = Math.ceil(card.getBoundingClientRect().height);
            const fonts = await fontFaceCss(getComputedStyle(card).fontFamily);
            const xhtml = new XMLSerializer().serializeToString(card);
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${h}"><foreignObject x="0" y="0" width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${CARD_W}px"><style>${fonts}\n${CARD_CSS}</style>${xhtml}</div></foreignObject></svg>`;
            const img = new Image();
            await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('卡片渲染失败')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
            await new Promise(r => setTimeout(r, fonts ? 350 : 60));
            const scale = Math.min(3, Math.sqrt(16e6 / (CARD_W * h)));
            const cv = document.createElement('canvas'); cv.width = Math.round(CARD_W * scale); cv.height = Math.round(h * scale);
            const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
            return await new Promise((res, rej) => { try { cv.toBlob(b => b ? res(b) : rej(new Error('导出失败')), 'image/png'); } catch (e) { rej(e); } });
        } finally { host.remove(); }
    }
    function download(blob, name) { const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
    function toast(msg, kind = 'info') { try { window.toastr?.[kind]?.(msg, '', { timeOut: 2200, preventDuplicates: true }); } catch (e) { } }
    async function saveImage() {
        const cur = await current(); if (!cur || !cur.st.total) return toast('先打开一个聊过天的角色', 'warning');
        const tplId = S().tpl || 'haitang';
        const ov = document.createElement('div'); ov.id = 'xs-img'; ov.innerHTML = '<div class="xs-imgbox"><div class="xs-wait">正在生成图片…</div></div>';
        document.body.appendChild(ov); ['touchstart', 'mousedown', 'pointerdown'].forEach(t => ov.addEventListener(t, e => e.stopPropagation()));
        requestAnimationFrame(() => ov.classList.add('in'));
        const close = () => { ov.classList.remove('in'); setTimeout(() => ov.remove(), 220); };
        let blob;
        try { blob = await cardToPng(exOf(cur.c, cur.st, tplId), tplId); }
        catch (e) { console.warn('[相识时光] 出图失败', e); close(); return toast('出图失败：' + (e?.message || e), 'error'); }
        const name = `相识时光_${nameOf(cur.c)}_${tplOf(tplId).short}_第${knowDays(cur.st.first)}天.png`;
        const url = URL.createObjectURL(blob);
        ov.querySelector('.xs-imgbox').innerHTML = `<div class="xs-imgsc"><img src="${url}" alt=""></div><div class="xs-imgtip">长按图片也可以保存 / 分享</div>
    <div class="xs-imgacts"><button type="button" data-x="close">关闭</button><button type="button" data-x="share">分享</button><button type="button" data-x="save" class="on">保存</button></div>`;
        ov.addEventListener('click', async e => {
            if (e.target === ov) return close();
            const b = e.target.closest('button'); if (!b) return;
            if (b.dataset.x === 'close') close();
            else if (b.dataset.x === 'save') { download(blob, name); toast('已保存', 'success'); }
            else if (b.dataset.x === 'share') {
                try { const f = new File([blob], name, { type: 'image/png' }); if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: '相识时光' }); else { download(blob, name); toast('这里不能直接分享，已保存图片'); } } catch (x) { }
            }
        });
    }

    /* ===== 美化的导入 / 导出（一套 = 模板 + 配色） ===== */
    function exportSkin() {
        const id = S().tpl || 'haitang', t = tplOf(id);
        const data = { format: 'xiangshi-skin', version: 2, name: S().skinName?.[id] || t.name, base: id, colors: tplColors(id) };
        download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `相识时光美化-${data.name.replace(/[\\/:*?"<>|\s]+/g, '')}.json`);
        toast('已导出这套美化', 'success');
    }
    async function importSkin(file) {
        try {
            const d = JSON.parse(await file.text());
            if (d.format !== 'xiangshi-skin' || !TPLS.some(t => t.id === d.base)) throw 0;
            const s = S(); const cols = {};
            for (const k of Object.keys(TPL_COLORS[d.base] || {})) { const v = hex6(d.colors?.[k]); if (v) cols[k] = v; }
            s.tpl = d.base; (s.colors = s.colors || {})[d.base] = cols; (s.skinName = s.skinName || {})[d.base] = String(d.name || '').slice(0, 30);
            save(); toast(`已导入「${d.name || tplOf(d.base).name}」`, 'success');
        } catch (e) { toast('不是相识时光的美化文件', 'error'); }
        refresh();
    }

    /* ===== 数据 ===== */
    const CACHE = {};
    async function statsCached(av, force) { if (force || !CACHE[av]) CACHE[av] = await statsOf(av); return CACHE[av]; }
    let pickAv = ''; // 从「所有角色」点进来看别的角色
    async function current(force) {
        const av = pickAv || curAvatar(); if (!av) return null;
        const c = (ctx().characters || []).find(x => x.avatar === av); if (!c) return null;
        return { c, st: await statsCached(av, force) };
    }
    let rank = null, ranking = false;

    /* ===== 整页面板（照「悬浮出字」：首页一格一格，点进去单独一页） ===== */
    const SV = p => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
    const I = {
        card: SV('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>'),
        skin: SV('<path d="M14.5 4.5l5 5-8 8-5-5zM6.5 12.5c-2 1-2.5 3-2.5 7 4 0 6-.5 7-2.5"/>'),
        who: SV('<circle cx="9" cy="9" r="3.5"/><circle cx="16.5" cy="10.5" r="2.8"/><path d="M3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5M15 15c2.8 0 5 1.8 5.6 5"/>'),
        stats: SV('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
        rank: SV('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0zM7 6H4a3 3 0 003 4M17 6h3a3 3 0 01-3 4"/>'),
        first: SV('<path d="M4 5h16v11H9l-5 4z"/>'),
        back: SV('<path d="M15 5l-7 7 7 7"/>'),
        close: SV('<path d="M6 6l12 12M18 6L6 18"/>'),
    };
    const isDark = () => {
        const c = getComputedStyle(document.body).getPropertyValue('--SmartThemeBodyColor') || getComputedStyle(document.body).color;
        const m = /(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)/.exec(c || '');
        return m ? (0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3]) > 150 : false;
    };
    const sw = (k, t, on) => `<label class="xs-cell xs-sw"><span>${t}</span><input type="checkbox" data-k="${k}" ${on ? 'checked' : ''}><i></i></label>`;
    const seg = (k, arr, cur) => `<div class="xs-seg">${arr.map(([v, t]) => `<button type="button" data-seg="${k}" data-v="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const tplName = () => { const id = S().tpl || 'haitang'; return S().skinName?.[id] || tplOf(id).name; };
    const MODULES = [
        { id: 'card', name: '相识卡片', note: () => tplName() },
        { id: 'skin', name: '美化', note: () => `${TPLS.length} 套 · 可导入导出` },
        { id: 'who', name: '头像', note: () => { const s = S(), a = s.avC !== false, b = s.avU !== false; return a && b ? '角色和我' : a ? '只有角色' : b ? '只有我' : '已关'; } },
        { id: 'stats', name: '详细数据', note: () => '时长、条数、几点聊' },
        { id: 'first', name: '第一句话', note: () => '你们最开始说的' },
        { id: 'rank', name: '所有角色', note: () => '按聊天时长排名' },
    ];
    let cur = null; // 当前页用的 { c, st }
    const PAGES = {
        home: {
            title: () => '相识时光',
            sub: () => cur ? `和 ${nameOf(cur.c)} 认识第 ${knowDays(cur.st.first)} 天 · 一共聊了 ${dur(cur.st.est)}` : '先打开一个角色的聊天',
            body: () => `<div class="xs-grid">${MODULES.map(m => `<button type="button" class="xs-tile" data-go="${m.id}"><span class="xs-ti">${I[m.id]}</span><b>${m.name}</b><small>${esc(m.note())}</small></button>`).join('')}</div>`,
        },
        card: {
            title: () => '相识卡片', sub: () => cur ? `${nameOf(cur.c)} · ${tplName()}` : '先打开一个角色的聊天',
            body: () => cur && cur.st.total ? `<div class="xs-pv"><div class="xs-pvi">${cardHtml(exOf(cur.c, cur.st, S().tpl || 'haitang'), S().tpl || 'haitang')}</div></div>
    <div class="xs-row2"><button type="button" class="xs-btn" data-go="skin">换美化</button><button type="button" class="xs-btn xs-dark" data-act="png">存成图片</button></div>` : '<div class="xs-card"><div class="xs-cell xs-empty">还没有聊过天</div></div>',
        },
        skin: {
            title: () => '美化', sub: () => '点一下就换上，卡片和存的图都跟着变',
            body: () => {
                const id = S().tpl || 'haitang', on = S().colors?.[id];
                const cur2 = on ? PALETTES.findIndex(p => Object.keys(p.c).every(k => !(k in (TPL_COLORS[id] || {})) || hex6(on[k]) === p.c[k])) : -1;
                return `<div class="xs-tpls">${TPLS.map(t => { const c = tplColors(t.id); return `<button type="button" class="xs-tpl${t.id === id ? ' on' : ''}" data-tpl="${t.id}"><i style="background:${c.bg || c.paper};border-color:${c.accent}"><s style="background:${c.accent}"></s></i><span>${t.short}</span></button>`; }).join('')}</div>
    <div class="xs-h3">配色 · ${esc(tplOf(id).name)}</div>
    <div class="xs-pals"><button type="button" class="xs-pal${!on ? ' on' : ''}" data-pal="-1"><i style="background:${(TPL_COLORS[id].bg || TPL_COLORS[id].paper)}"><s style="background:${TPL_COLORS[id].accent}"></s></i><span>默认</span></button>${PALETTES.map((p, i) => `<button type="button" class="xs-pal${i === cur2 ? ' on' : ''}" data-pal="${i}"><i style="background:${p.c.bg}"><s style="background:${p.c.accent}"></s></i><span>${p.n}</span></button>`).join('')}</div>
    <div class="xs-h3">美化文件</div>
    <div class="xs-card"><button type="button" class="xs-cell" data-act="imp"><span>导入美化</span><em>.json</em></button><button type="button" class="xs-cell" data-act="exp"><span>导出这套</span><em>${esc(tplName())}</em></button></div>
    <div class="xs-foot">导出的文件记着模板和配色，发给别人导入就是同一套。</div>`;
            },
        },
        who: {
            title: () => '头像', sub: () => '卡片上显示谁的头像',
            body: () => { const s = S(); return `<div class="xs-card">${sw('avC', '显示角色头像', s.avC !== false)}${sw('avU', '显示我的头像', s.avU !== false)}</div>
<div class="xs-h3">头像大小</div>${seg('avSize', [['l', '大'], ['m', '中'], ['s', '小']], s.avSize || 'l')}
<div class="xs-foot">每套卡片上面都有一排头像，下面写相识第几天。两个都关就不显示。</div>`; },
        },
        stats: {
            title: () => '详细数据', sub: () => cur ? nameOf(cur.c) : '先打开一个角色的聊天',
            body: () => {
                if (!cur || !cur.st.total) return '<div class="xs-card"><div class="xs-cell xs-empty">还没有聊过天</div></div>';
                const st = cur.st, live = S().live[cur.c.avatar] || 0, mx = Math.max(...st.hours, 1), top = st.hours.indexOf(mx);
                const W = 320, H = 120, bw = W / 24;
                const bars = st.hours.map((n, h) => { const bh = Math.max(2, n / mx * H); return `<rect class="${h === top ? 'xs-bar-on' : 'xs-bar'}" x="${h * bw + 1.5}" y="${H - bh}" width="${bw - 3}" height="${bh}" rx="2"/>`; }).join('');
                const row = (k, v) => `<div class="xs-cell"><span>${k}</span><em>${v}</em></div>`;
                return `<div class="xs-card xs-hero"><small>认识第</small><b>${knowDays(st.first)} 天</b><div class="xs-stats"><div><b>${dur(st.est)}</b><small>一共聊了</small></div><div><b>${big(st.total)}</b><small>条消息</small></div><div><b>${big(st.words)}</b><small>字</small></div></div></div>
    <div class="xs-h3">时间</div><div class="xs-card">${row('第一次聊天', fmtDate(st.first))}${row('上一次', `${fmtDate(st.last)} · ${ago(st.last)}`)}${row('聊过几天', `${st.days} 天`)}${row('最长连续', `${st.streak} 天`)}${row('聊了几次', `${st.sessions} 次`)}${row('真正陪着', live ? dur(live) : '记录中')}</div>
    <div class="xs-h3">消息</div><div class="xs-card">${row('你说了', `${big(st.me)} 条`)}${row('TA 说了', `${big(st.ta)} 条`)}${row('聊天记录', `${st.chats} 个`)}</div>
    <div class="xs-h3">最常在 ${top} 点聊</div><div class="xs-card xs-chart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${bars}</svg><div class="xs-cap"><span>0</span><span>6</span><span>12</span><span>18</span><span>23</span></div></div>
    <div class="xs-foot">「一共聊了」按消息时间算，隔 20 分钟以上算新的一次；「真正陪着」从装上插件那天起记录。</div>`;
            },
        },
        first: {
            title: () => '第一句话', sub: () => cur ? `${fmtDate(cur.st.first)}` : '先打开一个角色的聊天',
            body: () => !cur || !cur.st.total ? '<div class="xs-card"><div class="xs-cell xs-empty">还没有聊过天</div></div>' :
                `<div class="xs-h3">${esc(nameOf(cur.c))}</div><div class="xs-card"><div class="xs-quote">${esc(clip(cur.st.firstTa, 400))}</div></div><div class="xs-h3">${esc(userName())}</div><div class="xs-card"><div class="xs-quote">${esc(clip(cur.st.firstMe, 400))}</div></div>`,
        },
        rank: {
            title: () => '所有角色', sub: () => rank ? `${rank.length} 个角色 · 点一下看 TA 的卡片` : '正在统计…',
            body: () => rank ? (rank.length ? `<div class="xs-card">${rank.map((r, i) => `<button type="button" class="xs-cell xs-rk" data-av="${esc(r.avatar)}"><i>${i + 1}</i><span><b>${esc(r.name)}</b><small>认识 ${knowDays(r.st.first)} 天 · ${big(r.st.total)} 条 · 上次 ${ago(r.st.last)}</small></span><em>${dur(r.st.est)}</em></button>`).join('')}</div>` : '<div class="xs-card"><div class="xs-cell xs-empty">还没有聊过天</div></div>')
                : '<div class="xs-card"><div class="xs-cell xs-empty" id="xs-rkp">正在统计…</div></div>',
        },
    };

    let sheet = null, stack = ['home'], openedAt = 0, pushed = false;
    async function open(page) {
        if (sheet) { go(page || 'home'); return; }
        pickAv = ''; stack = page && page !== 'home' ? ['home', page] : ['home'];
        injectCardCss();
        sheet = document.createElement('div'); sheet.id = 'xs-sheet';
        sheet.innerHTML = `<div class="xs-mask"></div><div class="xs-pane"><div class="xs-top"><div class="xs-grab"></div><button type="button" class="xs-rb xs-back" aria-label="返回">${I.back}</button><span class="xs-sp"></span><button type="button" class="xs-rb xs-close" aria-label="关闭">${I.close}</button></div><div class="xs-scroll"><div class="xs-page"></div></div></div><input type="file" accept=".json,application/json" class="xs-file" hidden>`;
        document.body.appendChild(sheet);
        ['touchstart', 'mousedown', 'pointerdown'].forEach(t => sheet.addEventListener(t, e => e.stopPropagation()));
        openedAt = Date.now();
        sheet.querySelector('.xs-mask').addEventListener('click', () => { if (Date.now() - openedAt > 500) close(); });
        sheet.addEventListener('click', onClick);
        sheet.addEventListener('change', e => { const k = e.target?.dataset?.k; if (!k) return; S()[k] = !!e.target.checked; save(); refresh(); });
        sheet.querySelector('.xs-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importSkin(f); });
        grabToClose();
        try { history.pushState({ xs: 1 }, ''); pushed = true; } catch (e) { }
        cur = null; renderPage();
        requestAnimationFrame(() => requestAnimationFrame(() => sheet && sheet.classList.add('in')));
        cur = await current(); refresh();
    }
    function close() {
        if (!sheet) return; const p = sheet; sheet = null; p.classList.remove('in'); setTimeout(() => p.remove(), 380);
        if (pushed) { pushed = false; try { history.back(); } catch (e) { } }
    }
    window.addEventListener('popstate', () => { if (sheet) { pushed = false; if (stack.length > 1) { try { history.pushState({ xs: 1 }, ''); pushed = true; } catch (e) { } back(); } else close(); } });
    function go(page) { if (page === 'home') stack = ['home']; else if (stack[stack.length - 1] !== page) stack.push(page); renderPage('fwd'); }
    function back() { if (stack.length > 1) { const was = stack.pop(); if (was === 'card' && pickAv && stack[stack.length - 1] === 'rank') { pickAv = ''; current().then(x => { cur = x; }); } renderPage('back'); } else close(); }
    function renderPage(dir) {
        if (!sheet) return;
        const id = stack[stack.length - 1], P = PAGES[id] || PAGES.home;
        sheet.classList.toggle('xs-dark', isDark());
        sheet.classList.toggle('xs-sub', stack.length > 1);
        const pg = sheet.querySelector('.xs-page');
        pg.innerHTML = `<h1 class="xs-h1">${esc(P.title())}</h1><div class="xs-subt">${esc(P.sub())}</div>${P.body()}`;
        pg.dataset.page = id;
        sheet.querySelector('.xs-scroll').scrollTop = 0;
        if (dir) { pg.classList.remove('xs-fwd', 'xs-bk'); void pg.offsetWidth; pg.classList.add(dir === 'back' ? 'xs-bk' : 'xs-fwd'); }
        fitPreview();
        if (id === 'rank' && !rank) loadRank();
    }
    function refresh() {
        if (!sheet) return;
        const sc = sheet.querySelector('.xs-scroll'), top = sc.scrollTop, id = stack[stack.length - 1], P = PAGES[id] || PAGES.home, pg = sheet.querySelector('.xs-page');
        pg.innerHTML = `<h1 class="xs-h1">${esc(P.title())}</h1><div class="xs-subt">${esc(P.sub())}</div>${P.body()}`;
        sc.scrollTop = top; fitPreview();
    }
    // 卡片按 360 宽画，手机上按比例缩到刚好一屏宽
    function fitPreview() {
        const pv = sheet?.querySelector('.xs-pv'); if (!pv) return;
        const inner = pv.querySelector('.xs-pvi'), card = inner.firstElementChild; if (!card) return;
        const id = S().tpl || 'haitang';
        card.setAttribute('style', cardStyle(id));
        const fit = () => { const k = Math.min(1, pv.clientWidth / CARD_W); inner.style.transform = `scale(${k})`; pv.style.height = Math.ceil(card.getBoundingClientRect().height) + 'px'; };
        fit(); card.querySelectorAll('img').forEach(i => i.complete || i.addEventListener('load', fit, { once: true }));
    }
    async function loadRank() {
        if (ranking) return; ranking = true;
        const list = (ctx().characters || []).filter(c => c?.avatar); const out = [];
        for (let i = 0; i < list.length; i++) {
            const p = document.getElementById('xs-rkp'); if (p) p.textContent = `正在统计 ${i + 1}/${list.length}…`;
            const st = await statsCached(list[i].avatar);
            if (st.total) out.push({ name: nameOf(list[i]), avatar: list[i].avatar, st });
        }
        out.sort((a, b) => b.st.est - a.st.est); rank = out; ranking = false;
        if (sheet && stack[stack.length - 1] === 'rank') refresh();
    }
    function grabToClose() {
        const top = sheet.querySelector('.xs-top'), pane = sheet.querySelector('.xs-pane');
        let y0 = 0, dy = 0, on = false;
        top.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; on = true; y0 = e.clientY; dy = 0; pane.style.transition = 'none'; try { top.setPointerCapture(e.pointerId); } catch (x) { } });
        top.addEventListener('pointermove', e => { if (!on) return; dy = Math.max(0, e.clientY - y0); pane.style.transform = `translateY(${dy}px)`; });
        const end = () => { if (!on) return; on = false; pane.style.transition = ''; pane.style.transform = ''; if (dy > 90) close(); };
        top.addEventListener('pointerup', end); top.addEventListener('pointercancel', end);
    }
    async function onClick(e) {
        const t = e.target.closest('button'); if (!t || !sheet) return;
        if (Date.now() - openedAt < 450) return;
        const d = t.dataset, s = S();
        if (t.classList.contains('xs-close')) return close();
        if (t.classList.contains('xs-back')) return back();
        if (d.go) return go(d.go);
        if (d.tpl) { s.tpl = d.tpl; save(); return refresh(); }
        if (d.pal !== undefined) { const id = s.tpl || 'haitang'; s.colors = s.colors || {}; if (d.pal === '-1') delete s.colors[id]; else s.colors[id] = { ...PALETTES[+d.pal].c }; if (s.skinName) delete s.skinName[id]; save(); return refresh(); }
        if (d.seg) { s[d.seg] = d.v; save(); return refresh(); }
        if (d.av) { pickAv = d.av; cur = await current(); return go('card'); }
        if (d.act === 'png') return saveImage();
        if (d.act === 'imp') return sheet.querySelector('.xs-file').click();
        if (d.act === 'exp') return exportSkin();
    }


    /* ---------- 入口 ---------- */
    function wand() {
        if (document.getElementById('xs-wand')) return;
        const m = document.getElementById('extensionsMenu'); if (!m) return;
        const it = document.createElement('div'); it.id = 'xs-wand'; it.className = 'list-group-item flex-container flexGap5 interactable'; it.tabIndex = 0;
        it.innerHTML = '<div class="fa-fw fa-solid fa-hourglass-half extensionsMenuExtensionButton"></div><span>相识时光</span>';
        it.addEventListener('click', () => open()); m.appendChild(it);
    }
    function panel() {
        if (document.getElementById('xs-settings')) return;
        const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings'); if (!host) return;
        const el = document.createElement('div'); el.id = 'xs-settings';
        el.innerHTML = `<div class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header"><b>相识时光</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
<div class="inline-drawer-content"><div class="flex-container"><div class="menu_button" id="xs-open">打开相识时光</div><div class="menu_button" id="xs-clear">清空陪伴记录</div></div>
<small>和每个角色认识多久、聊了多久。入口也在魔法棒里。</small></div></div>`;
        host.appendChild(el);
        el.querySelector('#xs-open').addEventListener('click', () => open());
        el.querySelector('#xs-clear').addEventListener('click', () => { if (confirm('清空所有角色的「真正陪着的时间」记录？')) { S().live = {}; S().since = Date.now(); save(); } });
    }
    function init() {
        S();
        const ui = () => { wand(); panel(); };
        ui();
        let n = 0; const t = setInterval(() => { ui(); if ((document.getElementById('xs-wand') && document.getElementById('xs-settings')) || ++n > 30) clearInterval(t); }, 1000);
        ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(ev => document.addEventListener(ev, act, { passive: true, capture: true }));
        try { const { eventSource, eventTypes: E } = ctx(); [E?.MESSAGE_RECEIVED, E?.MESSAGE_SENT, E?.STREAM_TOKEN_RECEIVED].filter(Boolean).forEach(t => eventSource.on(t, act)); } catch (e) { }
        try { const { eventSource, eventTypes: E } = ctx(); [E?.MESSAGE_RECEIVED, E?.MESSAGE_SENT, E?.MESSAGE_DELETED].filter(Boolean).forEach(t => eventSource.on(t, () => { const a = curAvatar(); if (a) delete CACHE[a]; rank = null; })); } catch (e) { }
        setInterval(tick, 15000);
        window.XiangShi = { open, close };
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
