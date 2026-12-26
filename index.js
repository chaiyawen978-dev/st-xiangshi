// 相识时光 · SillyTavern 前端扩展
// 魔法棒 → 相识时光：和当前角色认识第几天、一共聊了多久、多少条消息多少字、聊了几天、最长连续几天、
// 最常在几点聊、第一次说了什么。还会从装上那天起，记下你真正开着这个聊天的时间。
// 底部「所有角色」：按聊天时长给全部角色排个名。
// 右上角：日间/夜间、美化（照着几套聊天美化做的样子，能导入导出）、把这一页存成图片。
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

    /* ---------- 美化（照着我的几套聊天美化做的统计卡片） ----------
       一套美化 = { name, css, html }。html 里用 {{占位}}，css 只管 .xs-card 里面。
       日间 / 夜间：卡片外层多一个 .xs-night，颜色用变量 --bg --fg --mute --line --soft --acc。 */
    const KEYS = 'char 角色名 · user 你的名字 · days 认识第几天 · first 第一次聊天时间 · firstDate 第一次日期 · firstTime 第一次几点 · last 上次聊天 · lastAgo 上次是多久前 · today 今天 · time 一共聊了 · live 真正陪着 · total 消息条数 · me 你说了几条 · ta TA 说了几条 · words 字数 · activeDays 聊过几天 · sessions 聊了几次 · streak 最长连续 · topHour 最常几点 · chats 几段聊天 · firstTa TA 的第一句 · firstMe 你的第一句 · avatars 头像（按设置：两个 / 只有角色 / 只有你 / 不要） · charAvatar 角色头像 · userAvatar 你的头像 · bars 24 小时柱状图';
    const BASE_CSS = `
.xs-card{--bg:#FFFFFF;--fg:#1C1C1E;--mute:#8E8E93;--line:#E5E5EA;--soft:#F2F2F7;--acc:#1C1C1E;
 background:var(--bg);color:var(--fg);font:15px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue","Microsoft YaHei",sans-serif;
 padding:22px 20px 24px;width:100%;box-sizing:border-box;border-radius:14px;overflow:hidden;-webkit-font-smoothing:antialiased}
.xs-card.xs-night{--bg:#000000;--fg:#F2F2F7;--mute:#8E8E93;--line:#2C2C2E;--soft:#1C1C1E;--acc:#F2F2F7}
.xs-card *{box-sizing:border-box;margin:0;padding:0}
.xs-card img{display:block}
.xs-card .av{width:44px;height:44px;border-radius:50%;object-fit:cover;background:var(--soft);flex:none}
.xs-card .bars{display:flex;align-items:flex-end;gap:2px;height:44px}
.xs-card .bars i{flex:1;background:var(--line);border-radius:2px;min-height:2px}
.xs-card .bars i.on{background:var(--acc)}
.xs-card .axis{display:flex;justify-content:space-between;font-size:10px;color:var(--mute);margin-top:4px}
.xs-card .mono{font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace}
.xs-card .xa{display:flex;align-items:center;flex:none}
.xs-card .xa .av+.av{margin-left:-10px;box-shadow:0 0 0 2px var(--bg)}`;

    const BUILTIN = [
        { id: 'plain', name: '简约', css: `
.hd{display:flex;align-items:center;gap:12px}
.k{font-size:12px;color:var(--mute)}
.big{font-size:32px;font-weight:700;line-height:1.2}
.sub{font-size:12px;color:var(--mute);margin:8px 0 16px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.c{background:var(--soft);border-radius:12px;padding:11px 13px}
.v{font-size:17px;font-weight:600;white-space:nowrap}
.l{font-size:11px;color:var(--mute);margin-top:2px}
.t{font-size:13px;font-weight:600;margin:16px 0 8px}
.q{font-size:13px;background:var(--soft);border-radius:12px;padding:9px 12px;margin-bottom:6px}
.q b{font-size:11px;background:var(--acc);color:var(--bg);border-radius:7px;padding:0 6px;margin-right:6px}`, html: `
<div class="hd">{{avatars}}<div><div class="k">和 {{char}} 认识</div><div class="big">第 {{days}} 天</div></div></div>
<div class="sub">第一次聊天 {{first}} · 上次 {{lastAgo}}</div>
<div class="grid">
<div class="c"><div class="v">{{time}}</div><div class="l">一共聊了</div></div>
<div class="c"><div class="v">{{live}}</div><div class="l">真正陪着</div></div>
<div class="c"><div class="v">{{total}}</div><div class="l">条消息 · 你 {{me}} / TA {{ta}}</div></div>
<div class="c"><div class="v">{{words}}</div><div class="l">字</div></div>
<div class="c"><div class="v">{{activeDays}} 天</div><div class="l">聊过天 · {{sessions}} 次</div></div>
<div class="c"><div class="v">{{streak}} 天</div><div class="l">最长连续</div></div></div>
<div class="t">最常在 {{topHour}} 点聊</div>{{bars}}
<div class="t">第一次说的话</div><div class="q"><b>TA</b>{{firstTa}}</div><div class="q"><b>你</b>{{firstMe}}</div>` },

        { id: 'sms', name: '定时短信', css: `
.xs-card{padding:18px 14px 14px}
.top{text-align:center}
.top .xa{justify-content:center;margin-bottom:6px}
.top .av{width:52px;height:52px}
.nm{font-size:15px;font-weight:600}
.st{font-size:12px;color:var(--mute)}
.sep{text-align:center;font-size:11px;color:var(--mute);margin:16px 0 10px}
.bn{background:var(--soft);border-radius:14px;padding:10px 12px;margin-bottom:14px}
.app{font-size:11px;color:var(--mute);letter-spacing:.5px}
.bt{font-size:14px;font-weight:600;margin-top:2px}
.me,.ta{margin-bottom:14px}
.meta{font-size:11px;color:var(--mute);text-align:right;margin-bottom:3px}
.me .tx{text-align:right}
.nmr{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;margin-bottom:3px}
.mini{width:18px;height:18px;border-radius:50%;object-fit:cover}
.tx{font-size:14.5px;line-height:1.75}
.dl{font-size:11px;color:var(--mute);margin-top:3px}
.bar{display:flex;align-items:center;gap:8px;border-top:.5px solid var(--line);padding-top:10px;margin-top:6px}
.bar .in{flex:1;height:32px;border:1px solid var(--line);border-radius:16px;padding:0 12px;font-size:13px;color:var(--mute);line-height:30px}
.bar .up{width:30px;height:30px;border-radius:50%;background:var(--acc);color:var(--bg);text-align:center;line-height:30px;font-size:15px;font-weight:700}
.bar .ck{width:22px;height:22px;border:1.5px solid var(--mute);border-radius:50%;position:relative}
.bar .ck::after{content:"";position:absolute;left:9px;top:4px;width:5px;height:6px;border-left:1.5px solid var(--mute);border-bottom:1.5px solid var(--mute)}`, html: `
<div class="top">{{avatars}}<div class="nm">{{char}}</div><div class="st">已设置 {{total}} 条定时消息</div></div>
<div class="sep">{{firstDate}}</div>
<div class="bn"><div class="app">时空胶囊</div><div class="bt">你们已经认识 {{days}} 天了</div></div>
<div class="me"><div class="meta">定时发送 · {{first}}</div><div class="tx">{{firstMe}}</div></div>
<div class="ta"><div class="nmr"><img class="mini" src="{{charAvatar}}">{{char}}</div><div class="tx">{{firstTa}}</div><div class="dl">已送达</div></div>
<div class="sep">{{today}}</div>
<div class="ta"><div class="nmr"><img class="mini" src="{{charAvatar}}">{{char}}</div><div class="tx">我们一共聊了 {{time}}，{{total}} 条消息、{{words}} 字。聊过 {{activeDays}} 天，最长连续 {{streak}} 天，最常在 {{topHour}} 点等你。</div><div class="dl">已送达</div></div>
<div class="bar"><span class="ck"></span><span class="in">短信</span><span class="up">↑</span></div>` },

        { id: 'ever', name: 'Ever After', css: `
.xs-card{text-align:center;--acc:#C9B48A}
.xs-card.xs-night{--acc:#C9B48A}
.rings{display:flex;justify-content:center;margin-bottom:10px}
.rings .av{width:48px;height:48px;box-shadow:0 0 0 2px var(--bg),0 0 0 3px var(--acc)}
.nm{font-size:17px;font-weight:600;letter-spacing:.5px}
.dt{font-size:11px;color:var(--mute);letter-spacing:2px;margin-top:2px}
.ttl{font-size:11px;color:var(--acc);letter-spacing:4px;margin:18px 0 8px}
.row{display:flex;align-items:baseline;gap:10px;padding:9px 0;border-bottom:.5px solid var(--line);text-align:left}
.tm{font-size:11px;color:var(--mute);width:44px;flex:none}
.st{font-size:13px;font-weight:600;width:56px;flex:none}
.v{font-size:13.5px;flex:1}
.vow{font-size:14px;line-height:1.8;color:var(--fg);margin:18px 6px 14px;font-style:italic}
.ft{display:flex;justify-content:space-between;font-size:10px;letter-spacing:2px;color:var(--acc)}`, html: `
<div class="rings">{{avatars}}</div>
<div class="nm">{{char}} &amp; {{user}}</div><div class="dt">{{today}}</div>
<div class="ttl">流 程 单</div>
<div class="row"><span class="tm">{{firstTime}}</span><span class="st">迎宾</span><span class="v">{{firstDate}} 初次相遇</span></div>
<div class="row"><span class="tm">Day</span><span class="st">签到</span><span class="v">今天是第 {{days}} 天</span></div>
<div class="row"><span class="tm">∞</span><span class="st">入场</span><span class="v">一共聊了 {{time}}</span></div>
<div class="row"><span class="tm">♡</span><span class="st">宣誓</span><span class="v">{{total}} 条消息 · {{words}} 字</span></div>
<div class="row"><span class="tm">○</span><span class="st">交换戒指</span><span class="v">{{activeDays}} 天在一起 · 最长连续 {{streak}} 天</span></div>
<div class="row"><span class="tm">{{topHour}}:00</span><span class="st">敬酒</span><span class="v">最常在这个时候见面</span></div>
<div class="vow">“{{firstTa}}”</div>
<div class="ft"><span>ALWAYS · {{char}}</span><span>FOREVER · {{user}}</span></div>` },

        { id: 'contrat', name: 'Contrat', css: `
.hd{display:flex;align-items:center;gap:12px;padding-bottom:14px;border-bottom:1px solid var(--fg)}
.hd .av{width:36px;height:36px}
.pt{font-size:14px;font-weight:600}
.cm{font-size:10px;letter-spacing:2px;color:var(--mute);margin-top:2px}
.art{padding:12px 0;border-bottom:.5px solid var(--line)}
.no{font-size:11px;color:var(--mute);margin-bottom:4px}
.art p{font-size:14px;line-height:1.8}
.note{font-size:11px;color:var(--mute);margin:12px 0 18px}
.sign{display:flex;gap:20px}
.sign div{flex:1}
.sign .l{display:block;font-size:11px;color:var(--mute)}
.sign .ln{display:block;font-size:16px;font-style:italic;font-family:"Snell Roundhand","Kaiti SC","STKaiti",serif;border-bottom:1px solid var(--fg);padding:6px 0 2px}`, html: `
<div class="hd">{{avatars}}<div><div class="pt">甲方 {{char}} · 乙方 {{user}}</div><div class="cm">CONTRAT DE MARIAGE · {{today}}</div></div></div>
<div class="art"><div class="no">§ 第 1 条 · 相识</div><p>甲乙双方自 {{first}} 起相识，至今第 {{days}} 天。</p></div>
<div class="art"><div class="no">§ 第 2 条 · 交谈</div><p>双方累计交谈 {{time}}，共 {{sessions}} 次。</p></div>
<div class="art"><div class="no">§ 第 3 条 · 记录</div><p>甲方发言 {{ta}} 条，乙方发言 {{me}} 条，合计 {{words}} 字。</p></div>
<div class="art"><div class="no">§ 第 4 条 · 履约</div><p>共同度过 {{activeDays}} 日，最长连续 {{streak}} 日未曾间断。</p></div>
<div class="art"><div class="no">§ 第 5 条 · 惯例</div><p>双方惯于 {{topHour}} 时相见，上次见面于 {{lastAgo}}。</p></div>
<div class="note">※ 本条解释权归甲方所有</div>
<div class="sign"><div><span class="l">甲方签字</span><span class="ln">{{char}}</span></div><div><span class="l">乙方签字</span><span class="ln">{{user}}</span></div></div>` },

        { id: 'aegis', name: 'Aegis Log', css: `
.hd{display:flex;align-items:center;gap:12px;margin-bottom:6px}
.vf{position:relative;padding:5px}
.vf .av{width:40px;height:40px;border-radius:4px}
.vf::before,.vf::after{content:"";position:absolute;width:10px;height:10px;border:1.5px solid var(--fg)}
.vf::before{left:0;top:0;border-right:0;border-bottom:0}
.vf::after{right:0;bottom:0;border-left:0;border-top:0}
.rec{font-size:11px;letter-spacing:1px;color:var(--mute);display:flex;align-items:center;gap:5px}
.rec i{width:7px;height:7px;border-radius:50%;background:#FF3B30;display:inline-block}
.nm{font-size:16px;font-weight:600}
.lg{padding:12px 0;border-bottom:.5px solid var(--line)}
.cap{font-size:10.5px;color:var(--mute);letter-spacing:.5px;margin-bottom:4px}
.tx{font-size:14px;line-height:1.8}`, html: `
<div class="hd"><div class="vf">{{avatars}}</div><div><div class="rec mono"><i></i>AEGIS · REC · {{today}}</div><div class="nm">{{char}}</div></div></div>
<div class="lg"><div class="cap mono">CAM 01 · 大门 · {{firstTime}}</div><div class="tx">首次接触：{{first}}。对象 {{user}}。</div></div>
<div class="lg"><div class="cap mono">CAM 02 · 主书房 · DAY {{days}}</div><div class="tx">监控第 {{days}} 天，累计接触 {{time}}，共 {{sessions}} 次。</div></div>
<div class="lg"><div class="cap mono">CAM 03 · 画廊 · LOG</div><div class="tx">记录 {{total}} 条（{{char}} {{ta}} / {{user}} {{me}}），{{words}} 字。</div></div>
<div class="lg"><div class="cap mono">CAM 04 · 玻璃花房 · STREAK</div><div class="tx">出现 {{activeDays}} 天，最长连续 {{streak}} 天。</div></div>
<div class="lg"><div class="cap mono">CAM 05 · 东翼 · {{topHour}}:00</div><div class="tx" style="margin-bottom:8px">活跃时段 {{topHour}}:00。</div>{{bars}}</div>
<div class="lg" style="border:0"><div class="cap mono">CAM 06 · 车库 · LAST SEEN</div><div class="tx">最后出现：{{lastAgo}}。</div></div>` },

        { id: 'appels', name: 'Appels Manqués', css: `
.hd{display:flex;align-items:center;gap:12px;margin-bottom:16px}
.aw{position:relative}
.aw .av{width:52px;height:52px}
.bd{position:absolute;right:-4px;top:-4px;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:#FF3B30;color:#fff;font-size:11px;font-weight:700;line-height:20px;text-align:center;border:2px solid var(--bg)}
.nm{font-size:18px;font-weight:600}
.mc{font-size:13px;color:#FF3B30}
.sh{font-size:12px;color:var(--mute);margin:4px 0 2px}
.r{display:flex;align-items:center;gap:12px;padding:11px 0;border-bottom:.5px solid var(--line)}
.ic{width:28px;height:28px;border-radius:50%;background:var(--soft);display:flex;align-items:center;justify-content:center;font-size:13px;flex:none}
.rt{flex:1;min-width:0}
.k{font-size:14px}
.s{font-size:11px;color:var(--mute)}
.rv{font-size:13px;color:var(--mute);white-space:nowrap}`, html: `
<div class="hd"><div class="aw">{{avatars}}<span class="bd">{{ta}}</span></div><div><div class="nm">{{char}}</div><div class="mc">{{ta}} 个未接来电</div></div></div>
<div class="sh">通话记录</div>
<div class="r"><span class="ic">↙</span><div class="rt"><div class="k">来电</div><div class="s">第一次 · {{first}}</div></div><span class="rv">第 {{days}} 天</span></div>
<div class="r"><span class="ic">◷</span><div class="rt"><div class="k">通话总时长</div><div class="s">共 {{sessions}} 次通话</div></div><span class="rv">{{time}}</span></div>
<div class="r"><span class="ic">↗</span><div class="rt"><div class="k">去电</div><div class="s">你打出去的</div></div><span class="rv">{{me}} 次</span></div>
<div class="r"><span class="ic">↙</span><div class="rt"><div class="k">来电</div><div class="s">{{words}} 字</div></div><span class="rv">{{ta}} 次</span></div>
<div class="r"><span class="ic">☾</span><div class="rt"><div class="k">最常来电</div><div class="s">通话 {{activeDays}} 天 · 连续 {{streak}} 天</div></div><span class="rv">{{topHour}}:00</span></div>
<div class="r" style="border:0"><span class="ic">↙</span><div class="rt"><div class="k">最近来电</div><div class="s">{{last}}</div></div><span class="rv">{{lastAgo}}</span></div>` },

        { id: 'clive', name: 'Clive Christian', css: `
.xs-card{--bg:#FBFAF7;--fg:#1A1714;--mute:#8C8279;--line:#E8E2D9;--soft:#F3EFE8;--acc:#B08D57;font-family:"Didot","Bodoni 72","Songti SC","STSong",Georgia,serif}
.xs-card.xs-night{--bg:#000000;--fg:#F3EFE8;--mute:#8E857A;--line:#2A2621;--soft:#141210;--acc:#B08D57}
.hd{display:flex;align-items:center;gap:12px}
.hd .av{width:36px;height:36px}
.mid{flex:1;text-align:center;min-width:0}
.cap{width:18px;height:10px;border:1px solid var(--acc);border-bottom:0;border-radius:3px 3px 0 0;margin:0 auto 3px}
.brand{font-size:22px;letter-spacing:1px}
.notes{font-size:9px;color:var(--mute);letter-spacing:.3px;white-space:nowrap}
.amber{height:1px;margin:12px 0 16px;background:linear-gradient(90deg,transparent,var(--acc),transparent)}
.no{text-align:center;font-size:44px;line-height:1.1;color:var(--acc)}
.nsub{text-align:center;font-size:12px;color:var(--mute);margin:4px 0 14px}
.r{padding:10px 0;border-bottom:.5px solid var(--line)}
.rh{font-size:11px;color:var(--mute);letter-spacing:.5px}
.rv{font-size:15px;margin-top:2px}
.dash{width:26px;height:1px;background:var(--acc);margin-top:6px}
.q{font-size:14px;line-height:1.85;text-align:center;margin-top:16px;font-style:italic}`, html: `
<div class="hd">{{avatars}}<div class="mid"><div class="cap"></div><div class="brand">Clive Christian</div><div class="notes">Nutmeg · Sandalwood · Spice · Amber · Leather</div></div></div>
<div class="amber"></div>
<div class="no">N°{{days}}</div><div class="nsub">与 {{char}} 相识的第 {{days}} 天</div>
<div class="r"><div class="rh">N°1 —— Nutmeg 肉豆蔻 · {{firstDate}}</div><div class="rv">前调：初次相遇 {{firstTime}}</div></div>
<div class="r"><div class="rh">N°2 —— Sandalwood 檀香</div><div class="rv">留香 {{time}}</div><div class="dash"></div></div>
<div class="r"><div class="rh">N°3 —— Spice 香料</div><div class="rv">{{total}} 句 · {{words}} 字</div></div>
<div class="r"><div class="rh">N°4 —— Amber 琥珀</div><div class="rv">{{activeDays}} 天 · 最长连续 {{streak}} 天</div><div class="dash"></div></div>
<div class="r" style="border:0"><div class="rh">N°5 —— Leather 皮革</div><div class="rv">最常在 {{topHour}}:00 · 上次 {{lastAgo}}</div></div>
<div class="q">“{{firstTa}}”</div>` },

        { id: 'glass', name: 'Glass Room', css: `
.gh{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.gh .av{width:38px;height:38px}
.ttl{font-size:24px;font-weight:700}
.sub{font-size:12px;color:var(--mute);margin-bottom:14px}
.tiles{display:flex;gap:8px;margin-bottom:14px}
.tile{flex:1;background:var(--soft);border-radius:14px;padding:10px 10px 9px;min-width:0}
.tv{font-size:14px;font-weight:600;line-height:1.3}
.tl{font-size:11px;color:var(--mute)}
.dev{display:flex;align-items:center;gap:10px;padding:11px 0;border-bottom:.5px solid var(--line)}
.dt{flex:1;min-width:0}
.dn{font-size:14px;font-weight:500}
.ds{font-size:11px;color:var(--mute)}
.ds i{display:inline-block;width:6px;height:6px;border-radius:50%;background:#34C759;margin-right:4px;vertical-align:1px}
.sw{width:40px;height:24px;border-radius:12px;background:var(--acc);position:relative;flex:none}
.sw::after{content:"";position:absolute;right:2px;top:2px;width:20px;height:20px;border-radius:50%;background:var(--bg)}`, html: `
<div class="gh"><div><div class="ttl">玻璃花房</div><div class="sub">从外面看不到里面 · {{char}} · {{user}}</div></div>{{avatars}}</div>
<div class="tiles"><div class="tile"><div class="tv">{{days}} 天</div><div class="tl">相识</div></div><div class="tile"><div class="tv">{{time}}</div><div class="tl">陪伴</div></div><div class="tile"><div class="tv">{{total}}</div><div class="tl">消息</div></div></div>
<div class="dev"><div class="dt"><div class="dn">温度</div><div class="ds"><i></i>已调节 · 第一次 {{first}}</div></div><span class="sw"></span></div>
<div class="dev"><div class="dt"><div class="dn">灯光</div><div class="ds"><i></i>最常在 {{topHour}}:00 亮着</div></div><span class="sw"></span></div>
<div class="dev"><div class="dt"><div class="dn">香氛</div><div class="ds"><i></i>{{words}} 字 · 你 {{me}} / TA {{ta}}</div></div><span class="sw"></span></div>
<div class="dev"><div class="dt"><div class="dn">窗帘</div><div class="ds"><i></i>开了 {{activeDays}} 天 · 连续 {{streak}} 天</div></div><span class="sw"></span></div>
<div class="dev" style="border:0"><div class="dt"><div class="dn">门锁</div><div class="ds"><i></i>上次开门 {{lastAgo}}</div></div><span class="sw"></span></div>` },

        { id: 'hands', name: 'Hold Hands', css: `
.xs-card{text-align:center}
.ht .xa{justify-content:center;margin-bottom:8px}
.ht .av{width:40px;height:40px}
.nm{font-size:20px;font-weight:700}
.cp{font-size:12px;color:var(--mute)}
.hs{margin:14px auto 6px;width:150px;height:44px}
.hs svg{width:150px;height:44px;fill:none;stroke:var(--fg);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.big{font-size:30px;font-weight:700}
.sb{font-size:12px;color:var(--mute);margin-bottom:12px}
.r{display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:.5px solid var(--line);text-align:left;font-size:14px}
.r span:last-child{color:var(--mute);white-space:nowrap}
.d{font-size:11px;color:var(--mute);text-align:left;margin-top:14px}
.q{font-size:14px;line-height:1.8;text-align:left;margin-top:4px}`, html: `
<div class="ht">{{avatars}}</div><div class="nm">{{char}}</div><div class="cp">18 · 20</div>
<div class="hs"><svg viewBox="0 0 150 44"><path d="M2 24h34"/><rect x="36" y="16" width="14" height="16" rx="5"/><path d="M50 19h18M50 23.5h20M50 28h17M41 16c0-5 3-7 7-6"/><path d="M148 24h-34"/><rect x="100" y="16" width="14" height="16" rx="5"/><path d="M100 19H82M100 23.5H80M100 28H83M109 16c0-5-3-7-7-6"/></svg></div>
<div class="big">第 {{days}} 天</div><div class="sb">● 第 {{sessions}} 次没牵上 · {{lastAgo}}</div>
<div class="r"><span>一起待了</span><span>{{time}}</span></div>
<div class="r"><span>说了 {{total}} 句话</span><span>{{words}} 字</span></div>
<div class="r"><span>见了 {{activeDays}} 天</span><span>最长连续 {{streak}} 天</span></div>
<div class="r"><span>总在这时候伸手</span><span>{{topHour}}:00</span></div>
<div class="d">第一次</div><div class="q">{{firstTa}}</div>` },
    ];

    const skinList = () => [...BUILTIN, ...(S().skins || [])];
    const curSkin = () => skinList().find(k => k.id === S().skin) || BUILTIN[0];
    // 别人给的美化：去掉脚本和 on 事件，只留样子
    const clean = h => String(h || '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/javascript:/gi, '');
    const cleanCss = c => String(c || '').replace(/<\/?style[^>]*>/gi, '').replace(/@import[^;]+;/gi, '');
    const RAW = new Set(['bars', 'charAvatar', 'userAvatar', 'avatars']);
    const WHO = [['b', '两个'], ['c', '只有角色'], ['u', '只有我'], ['no', '不要']];
    const avatarsHtml = V => { const w = S().who || 'b'; if (w === 'no') return ''; const c = `<img class="av ac" src="${V.charAvatar}">`, u = `<img class="av au" src="${V.userAvatar}">`; return `<span class="xa xa-${w}">${w === 'c' ? c : w === 'u' ? u : c + u}</span>`; };
    const fill = (tpl, V) => (V = { ...V, avatars: avatarsHtml(V) }, tpl).replace(/\{\{(\w+)\}\}/g, (m, k) => RAW.has(k) ? String(V[k] ?? '') : esc(V[k] ?? ''));
    const ph = n => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#E5E5EA"/><text x="40" y="52" font-size="34" text-anchor="middle" fill="#8E8E93" font-family="sans-serif">${esc(String(n || '?').slice(0, 1))}</text></svg>`);
    function userAvatar() {
        const img = document.querySelector('#chat .mes[is_user="true"] .avatar img') || document.querySelector('#user_avatar_block .avatar.selected img');
        return img?.getAttribute('src') || ph(ctx().name1);
    }
    function valuesOf(c, st) {
        const cut = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 90) || '……';
        const live = S().live[c.avatar] || 0;
        const maxH = Math.max(...st.hours, 1), topH = st.hours.indexOf(Math.max(...st.hours));
        const d = new Date();
        return {
            char: nameOf(c), user: ctx().name1 || '你', days: knowDays(st.first),
            first: fmtDate(st.first), firstDate: day(st.first), firstTime: fmtDate(st.first).slice(11), last: fmtDate(st.last), lastAgo: ago(st.last),
            today: `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`,
            time: dur(st.est), live: live ? dur(live) : '记录中', total: big(st.total), me: big(st.me), ta: big(st.ta), words: big(st.words),
            activeDays: st.days, sessions: st.sessions, streak: st.streak, topHour: topH, chats: st.chats, firstTa: cut(st.firstTa), firstMe: cut(st.firstMe),
            charAvatar: esc(`/thumbnail?type=avatar&file=${encodeURIComponent(c.avatar)}`), userAvatar: esc(userAvatar()),
            bars: `<div class="bars">${st.hours.map((n, h) => `<i class="${h === topH ? 'on' : ''}" style="height:${Math.max(4, Math.round(n / maxH * 100))}%"></i>`).join('')}</div><div class="axis"><span>0</span><span>6</span><span>12</span><span>18</span><span>23</span></div>`,
        };
    }
    let lastCard = null; // { c, st } 最近一次画的卡片，存图用
    function cardHtml(V) { const k = curSkin(); return { css: BASE_CSS + '\n' + k.css, html: `<div class="xs-card${S().night ? ' xs-night' : ''}">${fill(k.html, V)}</div>` }; }
    function paintCard(V) {
        const host = root?.querySelector('.xs-body'); if (!host) return;
        host.innerHTML = '<div class="xs-cardhost"></div><div class="xs-note">「一共聊了」按消息时间算，隔 20 分钟以上算新的一次；「真正陪着」从装上插件那天起记录。</div>';
        const sh = host.querySelector('.xs-cardhost').attachShadow({ mode: 'open' });
        const { css, html } = cardHtml(V);
        sh.innerHTML = `<style>:host{all:initial;display:block}${css}.xs-card{border-radius:0}</style>${html}`;
        tint(getComputedStyle(sh.querySelector('.xs-card')).backgroundColor);
    }
    // 整页跟着美化的底色走，深色底时顶栏底栏也变深
    function tint(bg) {
        const sheet = root?.querySelector('.xs-sheet'); if (!sheet) return;
        if (!bg) { sheet.style.removeProperty('background-color'); root.classList.remove('dk'); return; }
        sheet.style.setProperty('background-color', bg, 'important');
        const m = bg.match(/\d+(\.\d+)?/g) || [255, 255, 255];
        root.classList.toggle('dk', (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) < 128);
    }

    /* ---------- 存成图片 ---------- */
    const toData = async src => { try { const b = await (await fetch(src)).blob(); return await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); }); } catch (e) { return ph('?'); } };
    async function saveImage() {
        if (!lastCard) return toast('先打开一个角色', 'warning');
        toast('正在生成图片…');
        try {
            const V = valuesOf(lastCard.c, lastCard.st);
            V.charAvatar = await toData(`/thumbnail?type=avatar&file=${encodeURIComponent(lastCard.c.avatar)}`);
            V.userAvatar = await toData(userAvatar());
            const { css, html } = cardHtml(V);
            const W = 390;
            // 先在页面外量高度
            const probe = document.createElement('div'); probe.style.cssText = `position:fixed;left:-9999px;top:0;width:${W}px`;
            const ps = probe.attachShadow({ mode: 'open' }); ps.innerHTML = `<style>${css}</style>${html}`;
            document.body.appendChild(probe); await new Promise(r => setTimeout(r, 120));
            const H = Math.ceil(ps.querySelector('.xs-card').getBoundingClientRect().height); probe.remove();
            const xhtml = new XMLSerializer().serializeToString(Object.assign(document.createElement('div'), { innerHTML: `<style>${css}</style>${html}` }));
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><foreignObject width="100%" height="100%">${xhtml}</foreignObject></svg>`;
            const img = new Image();
            await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
            const k = 3, cv = document.createElement('canvas'); cv.width = W * k; cv.height = H * k;
            const g = cv.getContext('2d'); g.scale(k, k); g.drawImage(img, 0, 0);
            const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
            if (!blob) throw new Error('blob');
            download(blob, `相识时光_${V.char}_第${V.days}天.png`);
            toast('图片已保存', 'success');
        } catch (e) { console.warn('[相识时光] 存图失败', e); toast('这个浏览器存不了图，换 Chrome 试试', 'error'); }
    }
    function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 8000); }
    function toast(msg, kind = 'info') { try { window.toastr?.[kind]?.(msg, '', { timeOut: 2400, preventDuplicates: true }); } catch (e) { } }

    /* ---------- 导入 / 导出美化 ---------- */
    function exportSkin(k) {
        const data = { format: 'xiangshi-skin', version: 1, name: k.name, keys: KEYS, css: k.css.trim(), html: k.html.trim() };
        download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `相识时光美化-${k.name}.json`);
    }
    async function importSkin(file) {
        try {
            const d = JSON.parse(await file.text());
            if (d.format !== 'xiangshi-skin' || !d.html) throw 0;
            const list = S().skins || (S().skins = []);
            const name = String(d.name || '我的美化').slice(0, 40);
            const old = list.find(x => x.name === name);
            const k = { id: old?.id || ('u' + Date.now().toString(36)), name, css: cleanCss(d.css), html: clean(d.html) };
            if (old) Object.assign(old, k); else list.push(k);
            S().skin = k.id; save(); toast(`已导入「${name}」`, 'success');
        } catch (e) { toast('不是相识时光的美化文件', 'error'); }
        showSkins();
    }
    function showSkins() {
        view = 'skin'; tint('');
        root.querySelector('.xs-n').textContent = '美化';
        const cur = curSkin().id;
        body(`<div class="xs-seg-t">头像</div><div class="xs-seg">${WHO.map(([v, t]) => `<button type="button" class="${(S().who || 'b') === v ? 'on' : ''}" data-act="who" data-v="${v}">${t}</button>`).join('')}</div><div class="xs-tip">选一套，「当前角色」那页就换成这个样子。导出的文件可以改了再导入，或者发给别人。</div>` + skinList().map(k => `<div class="xs-row xs-sk" data-act="pick" data-id="${esc(k.id)}"><span class="xs-dot${k.id === cur ? ' on' : ''}"></span><div class="xs-t"><div class="xs-ti">${esc(k.name)}</div><div class="xs-rs">${k.id.startsWith('u') ? '导入的' : '内置'}</div></div>${k.id.startsWith('u') ? `<button type="button" class="xs-mini" data-act="delskin" data-id="${esc(k.id)}">删除</button>` : ''}</div>`).join(''));
        root.querySelector('.xs-foot').innerHTML = `<button type="button" class="xs-sec" data-act="impskin">导入美化</button><button type="button" class="xs-sec" data-act="expskin">导出这套</button><button type="button" class="xs-main" data-act="one">好了</button>`;
    }

    /* ---------- 页面 ---------- */
    let root = null, view = 'one', rank = null, ranking = false;
    const X = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
    const MOON = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/></svg>';
    const BRUSH = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M14.5 4.5l5 5-8 8-5-5zM6.5 12.5c-2 1-2.5 3-2.5 7 4 0 6-.5 7-2.5"/></svg>';
    const PIC = '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M20 16l-5-5-8 8"/></svg>';
    function open() {
        try { const m = document.getElementById('extensionsMenu'); if (m) m.style.display = 'none'; } catch (e) { }
        if (root) return;
        root = document.createElement('div'); root.id = 'xs_root';
        root.innerHTML = `<div class="xs-sheet">
<div class="xs-hd"><div class="xs-name">相识时光</div><div class="xs-n"></div><button type="button" class="xs-x" data-act="night" aria-label="日间夜间">${MOON}</button><button type="button" class="xs-x" data-act="skin" aria-label="美化">${BRUSH}</button><button type="button" class="xs-x" data-act="img" aria-label="存图">${PIC}</button><button type="button" class="xs-x" data-act="close" aria-label="关闭">${X}</button></div>
<div class="xs-body"></div><div class="xs-foot"></div><input type="file" accept=".json" class="xs-file" hidden></div>`;
        root.querySelector('.xs-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importSkin(f); });
        document.body.appendChild(root);
        void root.offsetHeight; root.classList.add('in');
        // 手机返回键 = 关掉
        try { history.pushState({ xs: 1 }, ''); pushed = true; } catch (e) { }
        root.addEventListener('click', e => {
            const b = e.target.closest('[data-act]'); if (!b) return;
            const a = b.dataset.act;
            if (a === 'close') close();
            else if (a === 'one') { view = 'one'; showOne(); }
            else if (a === 'rank') { view = 'rank'; showRank(); }
            else if (a === 're') { if (view === 'rank') { rank = null; showRank(); } else showOne(); }
            else if (a === 'night') { S().night = !S().night; save(); if (view === 'one' && lastCard) paintCard(valuesOf(lastCard.c, lastCard.st)); }
            else if (a === 'skin') view === 'skin' ? showOne() : showSkins();
            else if (a === 'img') saveImage();
            else if (a === 'who') { S().who = b.dataset.v; save(); showSkins(); }
            else if (a === 'pick') { S().skin = b.dataset.id; save(); showSkins(); }
            else if (a === 'delskin') { e.stopPropagation(); S().skins = (S().skins || []).filter(k => k.id !== b.dataset.id); if (S().skin === b.dataset.id) S().skin = 'plain'; save(); showSkins(); }
            else if (a === 'impskin') root.querySelector('.xs-file').click();
            else if (a === 'expskin') exportSkin(curSkin());
        });
        view = curAvatar() ? 'one' : 'rank';
        view === 'one' ? showOne() : showRank();
    }
    let pushed = false;
    window.addEventListener('popstate', () => { if (root) { pushed = false; close(); } });
    function close() { if (!root) return; const r = root; root = null; r.classList.remove('in'); setTimeout(() => r.remove(), 200); if (pushed) { pushed = false; try { history.back(); } catch (e) { } } }
    const body = h => { if (root) root.querySelector('.xs-body').innerHTML = h; };
    const foot = () => { if (root) root.querySelector('.xs-foot').innerHTML = `<button type="button" class="${view === 'one' ? 'xs-main' : 'xs-sec'}" data-act="one">当前角色</button><button type="button" class="${view === 'rank' ? 'xs-main' : 'xs-sec'}" data-act="rank">所有角色</button><button type="button" class="xs-sec xs-re" data-act="re">刷新</button>`; };

    async function showOne() {
        view = 'one'; tint(''); foot();
        const av = curAvatar();
        const c = (ctx().characters || []).find(x => x.avatar === av);
        if (!c) { root.querySelector('.xs-n').textContent = ''; body('<div class="xs-empty">先打开一个角色的聊天</div>'); return; }
        root.querySelector('.xs-n').textContent = nameOf(c);
        body('<div class="xs-empty">正在翻聊天记录…</div>');
        const st = await statsOf(av);
        if (!root || view !== 'one') return;
        if (!st.total) { body('<div class="xs-empty">还没有聊过天</div>'); return; }
        lastCard = { c, st };
        paintCard(valuesOf(c, st));
    }

    async function showRank() {
        tint(''); foot();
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
