// ==UserScript==
// @name         第二书包网 · 整章阅读
// @namespace    https://www.camtonic.com/
// @version      4.1.0
// @description  青简阅读：书城、搜索、书架、历史、目录、书签、自动续读及同章合并。仅保存在本机。
// @match        https://www.camtonic.com/*
// @match        https://camtonic.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(() => {
    'use strict';
    const pathPattern = /^(\/\d+\/\d+\/)(\d+)(?:_(\d+))?\.html$/;
    const current = location.pathname.match(pathPattern);
    const inFrame = window.top !== window.self;
    const origin = location.origin;
    const allowedLinks = new WeakMap();
    const actions = new WeakMap();
    let reader;
    let pageBooks = [];
    let overlay;
    let backFocus;

    function localURL(value) {
        try {
            const url = new URL(value, location.href);
            if (url.origin === origin && url.protocol === location.protocol && !url.username && !url.password) return url;
        } catch {}
        return null;
    }

    const channels = {mulu:'分类',quanji:'完本',top:'排行',remen:'排行',search:'搜索结果',zuozhe:'作者作品',hists:'历史'};
    const sectionName = location.pathname.split('/')[1];
    const managedPage = !!current || location.pathname === '/' || /^\/xiaoshuo\/\d+\/?$/.test(location.pathname) || Object.hasOwn(channels,sectionName);

    function installPolicy() {
        const chapterScripts = `'unsafe-inline' ${origin}/static/simple/jquery.min.js https://cdn.staticfile.org/crypto-js/4.1.1/crypto-js.js`;
        const connections = `${origin}/search ${origin}/search/ ${origin}/xiaoshuo/`;
        const policy = document.createElement('meta');
        policy.httpEquiv = 'Content-Security-Policy';
        policy.content = [
            "default-src 'none'", "base-uri 'none'", `form-action ${origin}/search`,
            "style-src 'unsafe-inline'", "font-src 'none'", "img-src 'none'", "media-src 'none'",
            "object-src 'none'", "worker-src 'none'", "manifest-src 'none'", "script-src-attr 'none'",
            `script-src ${current ? chapterScripts : "'none'"}`,
            `frame-src ${current && !inFrame ? origin + current[1] : "'none'"}`,
            `connect-src ${inFrame ? "'none'" : connections}`
        ].join('; ');
        const dns = document.createElement('meta');
        dns.httpEquiv = 'x-dns-prefetch-control';
        dns.content = 'off';
        document.head.prepend(policy,dns);
    }
    if (managedPage && document.head) installPolicy();
    else if (managedPage) {
        const headObserver = new MutationObserver(() => {
            if (!document.head) return;
            headObserver.disconnect();
            installPolicy();
        });
        headObserver.observe(document, { childList: true, subtree: true });
    }

    window.open = () => null;
    window.navigation?.addEventListener('navigate', event => {
        if (!event.cancelable || event.navigationType === 'traverse') return;
        if (!(reader ? readerURL(event.destination.url) : localURL(event.destination.url))) event.preventDefault();
    });
    if (inFrame) return;

    function readerURL(raw) {
        const url = localURL(raw);
        if (!url) return null;
        const path = url.pathname;
        return path === '/' || pathPattern.test(path) || /^\/xiaoshuo\/\d+\/?$/.test(path) ||
            Object.hasOwn(channels,path.split('/')[1]) ? url : null;
    }
    const prefs = store('prefs',{ size:20, leading:1.9, serif:false, tone:'rice', dark:false });
    prefs.optInPreload ??= false;
    const pendingView = document.createElement('style');
    let revealTimer;
    function reveal() {
        clearTimeout(revealTimer);
        pendingView.remove();
    }
    function prepareView() {
        const paper = current && prefs.tone === 'rice' ? '#faf5e9' : current && prefs.tone === 'leaf' ? '#e5f0e5' : '#f7f9f8';
        pendingView.textContent = `html:root {background:${prefs.dark ? '#171e20' : paper} !important;}
            html:root body {opacity:0 !important;pointer-events:none !important;transition:none !important;}`;
        document.documentElement.append(pendingView);
        revealTimer = setTimeout(reveal,12000);
    }
    function whenRootReady(callback) {
        if (document.documentElement) return callback();
        const observer = new MutationObserver(()=>{
            if (!document.documentElement) return;
            observer.disconnect();
            callback();
        });
        observer.observe(document,{childList:true});
    }
    if (managedPage) {
        whenRootReady(prepareView);
    }

    function handleClick(event) {
        const hit = event.composedPath()[0];
        const target = hit.closest?.('a,area,button');
        if (reader) {
            event.stopImmediatePropagation();
            if (hit.closest?.('input,select,textarea') && reader.contains(hit)) return;
            const safe = target && reader.contains(target) && allowedLinks.get(target);
            if (safe && target.href === safe && !target.hasAttribute('download')) {
                target.removeAttribute('target');
                target.removeAttribute('ping');
                if (current && event.type === 'click' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && switchChapter(safe)) event.preventDefault();
                return;
            }
            event.preventDefault();
            if (event.type !== 'click') return;
            if (target && reader.contains(target)) actions.get(target)?.();
            else if (overlay && hit === overlay) closePanel();
            else if (!overlay && body.contains(hit) && !window.getSelection()?.toString()) reader.classList.toggle('quiet');
            return;
        }
        if (!target?.hasAttribute('href')) return;
        const link = target.getAttribute('href');
        if (!localURL(link) && !/^javascript:(?:addbookcase\(|;?$)/i.test(link)) {
            event.preventDefault();
            event.stopImmediatePropagation();
        } else if (localURL(link)) {
            target.removeAttribute('target');
            target.removeAttribute('ping');
        }
    }
    for (const type of ['click', 'auxclick']) window.addEventListener(type, handleClick, true);
    for (const type of ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup']) {
        window.addEventListener(type, event => {
            if (reader) event.stopImmediatePropagation();
        }, { capture: true, passive: true });
    }

    const style = document.createElement('style');
    style.textContent = `
        .zdhf, .app, .app1, .app_tj, .txtguanggao, .pic4, .footer-fixed-nav, #htmlContenthtml, ins[data-key],
        a[rel~="external"], body > [style*="position: fixed"], body > [style*="position:fixed"],
        body > [style*="2147483646"], body > [style*="2147483647"],
        img, picture, video, canvas, iframe, object, embed, .bookcover, .book .image,
        #btn-All, #acontent ~ .tuijian { display: none !important; }
        body, #rtext, #rtext * { background-image: none !important; }
        #list-chapterAll { display: block !important; }
        html.ct-reading body > :not(#ct-host) { display: none !important; pointer-events: none !important; }
        html.ct-reading body > #ct-host { all:initial !important; display:block !important; }
        html.ct-reading, html.ct-reading body { margin: 0 !important; padding: 0 !important;
            background: var(--ct-bg) !important; min-width: 0 !important; overflow-x: hidden; }
        html.ct-reading { --ct-bg:#f7f9f8; --ink:#1e3231; --muted:#627672; --accent:#11695e; --rule:#dce5e1; --paper:white; --tint:#e1efea; --song:'Songti SC','Noto Serif CJK SC',SimSun,serif; }
        html.ct-reading[data-tone=rice] { --ct-bg:#faf5e9; --paper:#fffbf2; --ink:#3a342b; --rule:#e8dfce; }
        html.ct-reading[data-tone=leaf] { --ct-bg:#e5f0e5; --paper:#f3faf2; --rule:#d0dfd2; }
        html.ct-reading.ct-dark { --ct-bg:#171e20; --paper:#222d2e; --ink:#d5dcd9; --muted:#9aafab; --accent:#8ad5c0; --rule:#364545; --tint:#28413b; color-scheme:dark; }
    `;
    const readerCSS = `
        #ct-reader, #ct-reader * { box-sizing:border-box; margin:0; padding:0; min-width:0; max-width:100%; }
        #ct-reader { display:block; width:min(100%,1060px); margin:auto; color:var(--ink); text-align:left; font:16px/1.6 system-ui,'Microsoft YaHei',sans-serif; overflow-wrap:anywhere; padding:0 clamp(16px,4.6vw,36px) 100px; }
        #ct-reader :is(button,a,input) { color:inherit; background:none; text-decoration:none; cursor:pointer; border:0; line-height:1.45; font-family:inherit; font-size:15px; touch-action:manipulation; }
        #ct-reader :is(a,button) { display:inline-flex; align-items:center; justify-content:center; gap:7px; min-height:42px; }
        #ct-reader :where(button,a):hover, #ct-reader .on { color:var(--accent); }
        #ct-reader :focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
        #ct-reader input { cursor:text; width:100%; font-size:16px; background:var(--paper); padding:11px 14px; border:1px solid var(--rule); border-radius:10px; }
        #ct-reader input[type=range] { padding:0; accent-color:var(--accent); height:24px; }
        #ct-reader svg { width:21px; height:21px; flex:none; }
        #ct-reader .line {display:flex; align-items:center; gap:12px; }
        #ct-reader .grow {flex:1;}
        #ct-reader .stack {display:flex; flex-direction:column; gap:5px; align-items:stretch; }
        #ct-reader .muted, #ct-reader small { font:14px/1.6 system-ui; color:var(--muted); }
        #ct-reader h1 { font:700 clamp(24px,3vw,32px)/1.5 var(--song); text-align:left; color:inherit; }
        #ct-reader h2 { font:650 20px/1.5 system-ui; margin:26px 0 14px; color:inherit; background:none; }
        #ct-reader h3 { font:600 17px/1.5 system-ui; }
        #ct-reader .trim { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; display:block; }
        #ct-reader .icon { min-width:40px; border-radius:50%; }
        #ct-reader .icon.on { background:var(--tint); }
        #ct-reader .soft, #ct-reader .solid { border-radius:10px; padding:9px 18px; color:var(--accent); background:var(--tint); font-weight:600; }
        #ct-reader .solid { background:var(--accent); color:var(--paper); }
        #ct-reader .brand { font:700 22px var(--song); color:var(--accent); letter-spacing:.04em; }
        #ct-reader .brand svg {width:28px;height:28px;}
        #ct-reader .mast { padding:14px 0; gap:16px; }
        #ct-reader .lookup { display:none; }
        #ct-reader .lookup button, #ct-reader .lookup-form button {flex:none;}
        #ct-reader .lookup-form {margin:12px 0;}
        #ct-reader .lookup-info {color:var(--muted);font-size:14px;}
        #ct-reader .lookup-dialog .bookgrid {grid-template-columns:1fr;}
        @media(min-width:760px){
            #ct-reader:not(.reading) {width:min(100%,1240px);}
            #ct-reader .mast {padding:22px 0;}
            #ct-reader .mast .lookup {display:flex;width:min(42vw,480px);gap:8px;margin-right:12px;}
            #ct-reader .mast .lookup-trigger {display:none;}
            #ct-reader .shade {align-items:center;padding:28px;}
            #ct-reader .shade .sheet {border-radius:18px;padding:12px 26px 26px;}
            #ct-reader .shade .lookup-dialog {width:min(100%,960px);}
            #ct-reader .lookup-dialog .bookgrid {grid-template-columns:repeat(2,minmax(0,1fr));}
        }
        #ct-reader .tabs { display:flex; gap:24px; border-bottom:1px solid var(--rule); overflow:auto; margin-bottom:20px; scrollbar-width:none; }
        #ct-reader .tabs > * { flex:none; font-size:16px; padding:0 1px 9px; border-bottom:3px solid transparent; }
        #ct-reader .tabs > .on { border-color:var(--accent); font-weight:700; }
        #ct-reader .feature { position:relative; display:flex; justify-content:flex-start; gap:22px; padding:clamp(20px,4vw,38px); border-radius:18px; overflow:hidden; color:#163b36; background:#e4f1ed; }
        #ct-reader .feature > svg {left:auto;max-width:850px;}
        #ct-reader .panorama { position:absolute; inset:0; height:100%; width:100%; pointer-events:none; }
        #ct-reader .feature .stack { position:relative; width:62%; gap:8px; align-items:flex-start; }
        #ct-reader .feature h1 {font-size:clamp(23px,3vw,32px); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;}
        #ct-reader .feature small { color:#295f55; font-size:13px; }
        #ct-reader .feature .blurb {max-width:400px;font:15px/1.7 system-ui;}
        @media(max-width:680px){ #ct-reader .feature .blurb{display:none;} }
        #ct-reader .feature .solid { background:#155d51; color:white; margin-top:6px; }
        #ct-reader .cover { position:relative; overflow:hidden; flex:none; width:70px; aspect-ratio: .72; color:#fff9e7; background:var(--cloth); border-radius:3px 6px 6px 3px; box-shadow:inset 5px 0 #0002,inset 6px 0 #fff3,0 3px 6px #102a291a; }
        #ct-reader .cover b {position:absolute; top:9%;right:14%;writing-mode:vertical-rl; font:600 14px/1.45 var(--song); height:79%; letter-spacing:.05em;overflow:hidden;text-shadow:0 1px 3px #18332a66;}
        #ct-reader .cover svg { position:absolute; top:auto; bottom:-8%; left:-38%; width:145%; max-width:none; height:53%; opacity:.42; mask-image:linear-gradient(transparent,#000 66%); }
        #ct-reader .big { width:clamp(104px,23vw,146px); }
        #ct-reader .big b {font-size:20px;}
        #ct-reader .bookgrid, #ct-reader .chapters {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:38px;}
        #ct-reader .ct-book-row {width:100%;padding:16px 0;border-bottom:1px solid var(--rule);gap:13px;}
        #ct-reader .ct-book-row>button, #ct-reader .ct-book-row>.soft {flex:none;}
        #ct-reader .ct-book-row>.icon {border:1px solid var(--rule);}
        #ct-reader .entry small {white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
        @media(max-width:450px){
            #ct-reader .ct-book-row, #ct-reader .ct-book-row .entry {gap:9px;}
            #ct-reader .entry .cover {width:54px;}
            #ct-reader .entry .cover b {font-size:12px;}
            #ct-reader .ct-book-row>.soft {padding-inline:10px;}
        }
        #ct-reader .entry { flex:1; display:flex; justify-content:flex-start; text-align:left; gap:16px; }
        #ct-reader .clamp { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
        #ct-reader .filter { display:flex; gap:8px; overflow:auto; scrollbar-width:none; margin:12px 0; }
        #ct-reader .filter>* { flex:none; border-radius:9px; min-height:36px; padding:6px 13px; background:var(--paper); }
        #ct-reader .filter .on { background:var(--tint); font-weight:600; }
        #ct-reader .detail {align-items:flex-start; gap:22px; padding:12px 0 22px; }
        #ct-reader .intro { line-height:1.9; margin:14px 0; white-space:pre-line; }
        #ct-reader .chapters a {justify-content:flex-start; border-bottom:1px solid var(--rule); padding:13px 2px; text-align:left; }
        #ct-reader .chapters .on {font-weight:bold;}
        #ct-reader .empty { padding:54px 10px; text-align:center; color:var(--muted); }
        #ct-reader .empty svg { width:42px; height:42px; margin-bottom:10px; }
        #ct-reader .empty a { margin-top:18px; }
        #ct-reader.reading {max-width:780px; padding-bottom:145px;}
        #ct-reader[aria-busy=true]::after {content:'正在切换章节…'; position:fixed; top:72px; left:50%; transform:translateX(-50%); z-index:6; padding:7px 16px; border-radius:18px; color:var(--paper); background:var(--accent); font-size:14px;}
        #ct-reader .bar { position:sticky; top:0; background:var(--ct-bg); border-bottom:1px solid var(--rule); z-index:4; height:60px; gap:4px; }
        #ct-reader .bar .trim {font-size:15px;}
        #ct-reader .chapter { margin:36px 0 24px; }
        #ct-reader .chapter small {display:block; margin-top:8px; font:13px/1.7 system-ui; }
        #ct-reader #booktxthtml { font:var(--ct-size,20px)/var(--leading,1.9) var(--face,system-ui); text-align:justify; }
        #ct-reader #booktxthtml p { font:inherit; margin:0 0 .85em; text-indent:2em; color:inherit; }
        #ct-reader > nav { display:flex; gap:10px; margin-top:32px; position:static; height:auto; width:auto; background:transparent; }
        #ct-reader > nav a { flex:1; padding:13px 2px; border-radius:10px; background:var(--paper); border:1px solid var(--rule); }
        #ct-reader > nav a:last-child { background:var(--accent); color:var(--paper); }
        #ct-reader .ct-hint {font-size:13px;text-align:center;color:var(--muted);margin-top:18px;}
        #ct-reader .dock { position:fixed; bottom:0; left:0; right:0; margin:auto; z-index:5; border-top:1px solid var(--rule); background:var(--paper); padding-bottom:env(safe-area-inset-bottom); }
        #ct-reader .tools {display:flex; align-items:center; margin:auto; max-width:680px; justify-content:space-around; padding:7px 0 9px;}
        #ct-reader .tools>* {flex:1; flex-direction:column; gap:3px; font-size:12px; min-height:48px;}
        #ct-reader .meter { height:3px; width:var(--progress,0%); background:var(--accent); }
        #ct-reader.quiet .bar {visibility:hidden;}
        #ct-reader.quiet .dock {display:none;}
        #ct-reader .shade {position:fixed;inset:0;z-index:15;display:grid;align-items:end;background:#0f22265c;}
        #ct-reader .sheet {background:var(--paper);border-radius:22px 22px 0 0;width:min(100%,650px);margin:0 auto;max-height:78dvh;overflow:auto;overscroll-behavior:contain;padding:12px 22px calc(25px + env(safe-area-inset-bottom));}
        #ct-reader .sheet .chapters {grid-template-columns:1fr;}
        #ct-reader .sheet .head {position:sticky;top:-12px;padding:7px 0;background:var(--paper);z-index:1;}
        #ct-reader .setting {padding:12px 0;gap:10px;flex-wrap:wrap;}
        #ct-reader .setting button {border:1px solid var(--rule); padding:6px 12px; border-radius:9px;}
        #ct-reader .setting button.on {border-color:var(--accent); background:var(--tint);}
        #ct-reader .toast {position:fixed;bottom:115px;left:50%;transform:translateX(-50%);padding:10px 18px;background:var(--ink);color:var(--paper);border-radius:12px;z-index:20;font-size:14px;width:max-content;}
        @media(max-width:680px){#ct-reader .ct-hint{display:none} #ct-reader .bookgrid,#ct-reader .chapters{grid-template-columns:1fr} #ct-reader .tabs{gap:20px} #ct-reader .feature .stack{width:78%} #ct-reader .mast{gap:11px} #ct-reader .bar .icon{min-width:35px} #ct-reader .brand{font-size:20px} #ct-reader .feature{padding:21px} #ct-reader .chapter{margin-top:26px}}
    `;
    function installStyle() {
        (document.head || document.documentElement).append(style);
    }
    whenRootReady(installStyle);

    const bookPath = current?.[1] || '';
    let chapterId = current?.[2];
    let pageNumber = Number(current?.[3] || 1);
    let firstPath = `${bookPath}${chapterId}.html`;
    const loading = /更多内容加载中|章节内容加载失败|本站只支持手机浏览器访问/;

    function chapterPath(raw) {
        if (!raw) return null;
        const url = localURL(raw);
        if (!url) return null;
        const match = url.pathname.match(pathPattern);
        if (url.origin !== location.origin || !match || match[1] !== bookPath) return null;
        return { path: url.pathname, id: match[2], page: Number(match[3] || 1) };
    }

    function destination(doc, forward) {
        const button = doc.querySelector(forward ? '.next-btn' : '.prev-btn:not(#linkIndex)');
        const href = button?.getAttribute('href');
        if (href && !/^(?:javascript:|#)/i.test(href)) return chapterPath(href);
        const pattern = forward ? /\bxlink\s*=\s*['"]([^'"]*)['"]/ : /\bslink\s*=\s*['"]([^'"]*)['"]/;
        for (const script of doc.head.querySelectorAll('script:not([src])')) {
            const match = script.textContent.match(pattern);
            if (match) return chapterPath(match[1].replaceAll('\\/', '/'));
        }
        return null;
    }

    function readPage(doc) {
        const heading = doc.querySelector('#acontent h1');
        const label = heading?.querySelector('small');
        const count = label?.textContent.match(/第\s*(\d+)\s*\/\s*(\d+)\s*页/);
        const body = doc.getElementById('booktxthtml');
        if (!count || !body || loading.test(body.textContent)) return null;
        const paragraphs = [...body.querySelectorAll(':scope > p')]
            .filter(paragraph => !paragraph.hidden && !paragraph.querySelector('a,script,style,iframe,button'))
            .map(paragraph => paragraph.textContent).filter(text => text.trim());
        if (!paragraphs.length) return null;
        return {
            title: heading.textContent.replace(label.textContent, '').trim().replace(/\s+/g, ' '),
            number: Number(count[1]), total: Number(count[2]),
            continues: !/^\s/.test(paragraphs[0]) && paragraphs.slice(1).some(text => /^\s/.test(text)),
            paragraphs: paragraphs.map(text => text.trim()),
            previous: destination(doc, false), next: destination(doc, true),
            nextLabel: doc.querySelector('.next-btn')?.textContent.trim()
        };
    }

    async function loadPage(path,signal) {
        if (!chapterPath(path)) throw new Error('非本书链接');
        const frame = document.createElement('iframe');
        frame.hidden = true;
        frame.setAttribute('aria-hidden', 'true');
        frame.setAttribute('sandbox', 'allow-same-origin allow-scripts');
        frame.src = path;
        document.body.append(frame);
        try {
            const timeout = Date.now() + 15000;
            while (Date.now() < timeout) {
                await new Promise(resolve => setTimeout(resolve, 120));
                if (signal?.aborted) throw new Error('已取消');
                const doc = frame.contentDocument;
                if (!doc || doc.location.pathname !== path || doc.readyState === 'loading') continue;
                const page = readPage(doc);
                if (page) return page;
            }
            throw new Error('分页未加载');
        } finally {
            frame.remove();
        }
    }

    function appendPage(page) {
        const last = body.lastElementChild;
        const join = last && (page.continues || /[，、：；,;—「『“（(]$/u.test(last.textContent));
        if (join) last.append(page.paragraphs[0]);
        const fragment = document.createDocumentFragment();
        for (const text of page.paragraphs.slice(join ? 1 : 0)) {
            fragment.append(element('p', text));
        }
        body.append(fragment);
    }

    function chapterStart(link) {
        return link && link.id !== chapterId ? `${bookPath}${link.id}.html` : null;
    }

    function element(tag, text = '') {
        const node = document.createElement(tag);
        node.textContent = text;
        return node;
    }

    function button(text, action) {
        const control = element('button', text);
        control.type = 'button';
        actions.set(control, action);
        return control;
    }

    const bookId = bookPath.split('/')[2] || location.pathname.match(/^\/xiaoshuo\/(\d+)/)?.[1];
    const directory = `/xiaoshuo/${bookId}/`;
    const keys = { ArrowLeft: null, ArrowRight: null, Enter: directory };
    const nav = element('nav');
    const label = element('small');
    const body = element('article');
    body.id = 'booktxthtml';

    function link(text, path) {
        const anchor = element('a', text);
        const url = readerURL(path);
        if (!url) return anchor;
        anchor.href = url.href;
        allowedLinks.set(anchor, anchor.href);
        return anchor;
    }

    function box(classes, ...children) {
        const block = element('div');
        block.className = classes;
        block.append(...children.filter(Boolean));
        return block;
    }

    const symbols = {
        book:'M12 6Q7 2 2 5v14q5-3 10 1 5-4 10-1V5q-5-3-10 1v14M6 9l2 1m8 0 2-1',
        back:'m14 5-7 7 7 7', right:'m9 5 7 7-7 7', close:'M5 5l14 14M5 19 19 5',
        shelf:'M4 4v16h4V4zM12 4v16m3-15 4-1 3 15-4 1z',
        mark:'M6 3h12v18l-6-4-6 4z', plus:'M12 5v14M5 12h14', check:'m4 12 5 5L20 6',
        list:'M8 6h13M8 12h13M8 18h13M3 6h.4M3 12h.4M3 18h.4',
        search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5 6 6',
        moon:'M20.8 13.2A9 9 0 1 1 10.7 3a7.7 7.7 0 0 0 10.1 10.2Z',
        sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
        font:'m2 19 6-15 6 15M4 14h8m9 5v-8h-3a3 3 0 0 0-3 3v2a3 3 0 0 0 3 3h3',
        history:'M3 4v6h6M3 10a9 9 0 1 1 1 7m8-10v5l4 2', sliders:'M3 7h6m4 0h8M3 17h10m4 0h4M9 4v6m8 4v6'
    };
    function icon(name) {
        const graphic = document.createElementNS('http://www.w3.org/2000/svg','svg');
        graphic.setAttribute('viewBox','0 0 24 24');
        graphic.setAttribute('aria-hidden','true');
        graphic.innerHTML = `<path d="${symbols[name]}" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`;
        return graphic;
    }

    function control(name, title, action, classes = 'icon', visible = false) {
        const node = typeof action === 'function' ? button('', action) : link('', action);
        node.className = classes;
        node.title = title;
        node.setAttribute('aria-label',title);
        if (name) node.append(icon(name));
        if (visible || !name) node.append(title);
        return node;
    }

    let sceneNumber = 0;
    function landscape() {
        const scene = document.createElementNS('http://www.w3.org/2000/svg','svg');
        scene.setAttribute('viewBox','0 0 800 240');
        scene.setAttribute('preserveAspectRatio','xMaxYMid slice');
        scene.setAttribute('aria-hidden','true');
        scene.setAttribute('class','panorama');
        scene.innerHTML = `<defs><linearGradient id="mist"><stop stop-color="#e4f1ed"/><stop offset=".64" stop-color="#e4f1ed" stop-opacity=".96"/><stop offset="1" stop-color="#e4f1ed" stop-opacity="0"/></linearGradient></defs>
        <path fill="#c9dfdc" d="M0 0h800v240H0z"/><circle cx="708" cy="62" r="28" fill="#f4b480"/>
        <path fill="#9cbdba" d="M230 179 429 89l24 4 29-17 48 22 37-8 43 26 58-31 26 13 78-49 28 9v147z"/>
        <path fill="#759f9e" d="m300 188 80-59 43-8 53-42 32 4 50 35 43-13 66 37 44-14 89-39v92z"/>
        <path fill="#456f70" d="M360 181 493 111l22 5 11-8 100 64 30 10zM660 174l35-32 28-7 22-18 10 4 45-32v85z"/>
        <path fill="#c4deda" d="M0 174h800v66H0z"/><path fill="#235256" d="m726 194 74-55v55zM480 148l141 51H420zM632 196q16 4 40 0l-8 6h-26zM651 196v-25l14 21z"/>
        <path fill="none" stroke="#2e5959" stroke-width="1.6" d="M612 57q6-2 11 4 3-7 10-8m8-12q5 0 8 4 2-5 8-6m-59 32q4 0 7 3 2-5 7-5"/>
        <path stroke="#f3faf4" d="M621 205h65m-29 5h15m-80 9h54m84-20h58m-73 6h25m-59 21h78m-210-13h50m69-32h21"/>
        <path fill="url(#mist)" d="M0 0h800v240H0z"/>`;
        const gradient = 'ct-mist-'+(++sceneNumber);
        scene.querySelector('linearGradient').id = gradient;
        scene.lastElementChild.setAttribute('fill',`url(#${gradient})`);
        return scene;
    }

    function store(key, fallback) {
        try { return JSON.parse(localStorage.getItem('qingjian:'+key)) ?? fallback; } catch { return fallback; }
    }
    function save(key, value) {
        try { localStorage.setItem('qingjian:'+key, JSON.stringify(value)); }
        catch { toast('浏览器存储不可用，本次更改无法保存'); }
    }
    function toast(message) {
        if (!reader) return;
        reader.querySelector('.toast')?.remove();
        const note = box('toast',message);
        note.setAttribute('role','status');
        reader.append(note);
        setTimeout(() => note.remove(),1800);
    }

    const library = store('books',{});
    const textAt = (scope, selector) => scope.querySelector(selector)?.textContent.trim() || '';
    function mount(reading = false) {
        for (const sheet of document.querySelectorAll('link[rel="stylesheet"][href*="/static/simple/"]')) sheet.disabled = true;
        const viewport = document.querySelector('meta[name="viewport"]');
        if (viewport) viewport.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
        reader = element('main');
        reader.id = 'ct-reader';
        if (reading) reader.className = 'reading';
        document.documentElement.classList.add('ct-reading');
        document.documentElement.classList.toggle('ct-dark',prefs.dark);
        if (typeof window.LoadReadSet === 'function') window.removeEventListener('load', window.LoadReadSet);
        const host = element('div');
        host.id = 'ct-host';
        const shadow = host.attachShadow({mode:'open'});
        shadow.append(element('style',readerCSS),reader);
        document.body.replaceChildren(host);
    }

    function closePanel() {
        if (!overlay) return;
        overlay.remove();
        overlay = null;
        document.documentElement.style.overflow = '';
        backFocus?.focus?.({preventScroll:true});
    }

    function panel(title) {
        closePanel();
        backFocus = reader.getRootNode().activeElement;
        const close = control('close','关闭',closePanel);
        const sheet = box('sheet',box('line head',box('grow',element('h3',title)),close));
        sheet.setAttribute('role','dialog');
        sheet.setAttribute('aria-label',title);
        overlay = box('shade',sheet);
        reader.append(overlay);
        document.documentElement.style.overflow = 'hidden';
        close.focus({preventScroll:true});
        return sheet;
    }
    window.addEventListener('keydown',event=>{ if (event.key === 'Escape') closePanel(); });

    function setBook(id, fields) {
        Object.assign(library[id] ||= {}, fields, {id});
        const saved = store('books',{});
        saved[id] = library[id];
        save('books',saved);
    }

    function shelfToggle(book, full = false) {
        const toggle = button('',()=>{
            const added = !library[book.id]?.added;
            setBook(book.id,{name:book.name,author:book.author || library[book.id]?.author || '',added});
            paint();
            toast(added ? '已加入书架' : '已移出书架');
        });
        function paint() {
            const added = library[book.id]?.added;
            toggle.className = full ? 'soft' : 'icon'+(added?' on':'');
            toggle.title = added ? '移出书架' : '加入书架';
            toggle.setAttribute('aria-label',toggle.title);
            toggle.replaceChildren(icon(added?'check':'plus'));
            if (full) toggle.append(added ? '已在书架' : '加入书架');
        }
        paint();
        return toggle;
    }

    function cover(book, big = false) {
        const sleeve = box(big?'cover big':'cover',landscape(),element('b',Array.from(book.name).slice(0,big?10:8).join('')));
        sleeve.style.setProperty('--cloth',['#355e68','#6a5672','#976751','#536a51','#475579','#376e67'][Number(book.id)%6]);
        sleeve.setAttribute('aria-hidden','true');
        return sleeve;
    }

    function listBooks(scope, selector = 'a[href*="/xiaoshuo/"]') {
        const books = new Map();
        for (const anchor of scope.querySelectorAll(selector)) {
            const id = localURL(anchor.getAttribute('href'))?.pathname.match(/^\/xiaoshuo\/(\d+)\/?$/)?.[1];
            const name = anchor.textContent.trim();
            if (!id || !name || books.has(id) || /^(阅读|详情|书页\/目录)$/.test(name)) continue;
            const card = anchor.closest('.bookbox,.item,li,dd,tr') || anchor.parentElement;
            const author = (textAt(card,'.author,.s4,dt span') || textAt(card,':scope > span')).replace(/^作者[：:]/,'');
            const intro = (textAt(card,'.update') || textAt(card,'dd,.cat a,.s3 a')).replace(/^简介[：:]\s*/,'');
            books.set(id,{id,name,author,intro});
        }
        return [...books.values()];
    }

    function searchBooks(doc) {
        const cards = listBooks(doc,'.bookbox .bookname a[href]');
        if (cards.length) return cards;
        const scope = doc.querySelector('.search-result, #search-main, .result-list, .content.book, .grid');
        return scope ? listBooks(scope) : [];
    }

    function bookGrid(books, source = '') {
        const grid = box('bookgrid');
        for (const book of books) {
            const item = library[book.id];
            const details = `/xiaoshuo/${book.id}/`;
            const entry = link('',details);
            entry.className = 'entry';
            const resume = source && item?.path && pathPattern.test(item.path);
            const info = box('stack grow',box('clamp',element('h3',book.name)),book.author && element('small',book.author),
                resume ? box('trim muted',`${item.chapter} · ${item.percent || 0}%`) : book.intro && box('clamp muted',book.intro));
            entry.append(cover(book),info);
            const row = box('line ct-book-row',entry);
            if (resume) row.append(control(null,'续读',item.path,'soft'));
            else row.append(shelfToggle(book));
            grid.append(row);
        }
        return grid;
    }

    function section(scope) {
        const result = new Map();
        const nodes = scope.querySelectorAll('#list-chapterAll a[href]');
        for (const anchor of nodes.length ? nodes : scope.querySelectorAll('.chapterlist dd a[href]')) {
            const path = localURL(anchor.getAttribute('href'))?.pathname;
            const match = path?.match(pathPattern);
            if (!match || match[1].split('/')[2] !== bookId || match[3]) continue;
            result.set(path,anchor.textContent.trim());
        }
        return [...result];
    }

    function showContents(container, entries) {
        let reverse = false;
        const chapters = box('chapters');
        const search = element('input');
        search.placeholder = '查找章节';
        search.type = 'search';
        const order = control(null,'倒序',()=>{ reverse = !reverse; order.textContent = reverse?'正序':'倒序'; refresh(); },'soft');
        const refresh = () => {
            const matches = entries.filter(([,name])=>name.toLowerCase().includes(search.value.trim().toLowerCase()));
            chapters.replaceChildren();
            for (const [path,name] of reverse ? matches.reverse() : matches) {
                const row = link(name,path);
                if (path === firstPath || (!current && path === library[bookId]?.path)) row.className = 'on';
                chapters.append(row);
            }
            if (!matches.length) chapters.append(box('empty','未找到章节'));
        };
        search.addEventListener('input', refresh);
        container.append(box('line',box('grow',search),order),chapters);
        refresh();
    }

    let chapterList;
    async function contents() {
        const sheet = panel('章节目录');
        const status = box('muted','正在读取目录…');
        sheet.append(status);
        try {
            if (!chapterList) {
                const response = await fetch(directory,{credentials:'same-origin',redirect:'error'});
                if (!response.ok) throw new Error();
                const entries = section(new DOMParser().parseFromString(await response.text(),'text/html'));
                if (!entries.length) throw new Error();
                chapterList = entries;
            }
            status.remove();
            showContents(sheet,chapterList);
            const selected = sheet.querySelector('.chapters .on');
            if (selected) sheet.scrollTop = Math.max(0,selected.offsetTop - sheet.offsetTop - 160);
        } catch { status.replaceWith(link('打开作品目录',directory)); }
    }

    function searchField(submit) {
        const query = element('input');
        query.type = 'search';
        query.placeholder = '输入书名或作者';
        query.setAttribute('aria-label',query.placeholder);
        query.enterKeyHint = 'search';
        query.maxLength = 50;
        const run = ()=>query.value.trim() ? submit(query.value.trim()) : query.focus();
        query.addEventListener('keydown',event=>{
            if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            if (!event.repeat) run();
        });
        return {query,run};
    }

    function submitSiteSearch(term) {
        const form = element('form');
        form.method = 'post';
        form.action = origin + '/search';
        form.acceptCharset = 'UTF-8';
        for (const [name,value] of Object.entries({searchkey:term,action:'login',searchtype:'all',submit:''})) {
            const field = element('input');
            Object.assign(field,{type:'hidden',name,value});
            form.append(field);
        }
        reader.append(form);
        HTMLFormElement.prototype.submit.call(form);
        form.remove();
    }

    function openSearch(initial = '') {
        const sheet = panel('搜索作品');
        sheet.classList.add('lookup-dialog');
        const {query,run} = searchField(term=>search(term));
        const status = box('lookup-info');
        status.setAttribute('role','status');
        const results = box('stack');
        const local = box('stack');
        let pending;
        function suggest() {
            pending?.abort();
            pending = null;
            status.textContent = '';
            results.replaceChildren();
            local.replaceChildren();
            const term = query.value.trim().toLowerCase();
            if (!term) return;
            const candidates = [...pageBooks,...Object.values(library).filter(item=>item.added || item.time)];
            const matches = new Map();
            for (const item of candidates) {
                if (`${item.name} ${item.author || ''}`.toLowerCase().includes(term)) matches.set(item.id,item);
            }
            if (matches.size) local.append(element('h2','本页、书架与历史'),bookGrid([...matches.values()],'saved'));
        }
        async function search(term, page = '') {
            pending?.abort();
            const request = new AbortController();
            pending = request;
            const timer = setTimeout(()=>request.abort(),15000);
            results.replaceChildren();
            status.textContent = `正在搜索「${term}」…`;
            sheet.scrollTop = 0;
            try {
                const options = {signal:request.signal,mode:'same-origin',credentials:'same-origin',redirect:'error'};
                if (!page) {
                    options.method = 'POST';
                    options.headers = {'Content-Type':'application/x-www-form-urlencoded'};
                    options.body = new URLSearchParams({searchkey:term});
                }
                const response = await fetch(page || '/search',options);
                if (pending !== request || !sheet.isConnected) return;
                if (response.status === 403) {
                    status.textContent = '站点拒绝了后台搜索（403）。可改用原站表单，在当前标签页打开结果。';
                    results.append(control(null,'用原站表单搜索',()=>submitSiteSearch(term),'soft'));
                    return;
                }
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const html = await response.text();
                if (request.signal.aborted || !sheet.isConnected) return;
                const doc = new DOMParser().parseFromString(html,'text/html');
                const books = searchBooks(doc);
                if (!books.length) {
                    status.textContent = /没有找到|未找到|暂无结果|没有符合|搜索结果为空/.test(doc.body.textContent)
                        ? `没有找到「${term}」` : '未能识别站点返回的搜索结果，请稍后重试。';
                    return;
                }
                status.textContent = `「${term}」 · 本页 ${books.length} 部作品`;
                local.replaceChildren();
                results.append(bookGrid(books));
                const pages = box('filter');
                for (const anchor of doc.querySelectorAll('.pages a[href], .pagination a[href]')) {
                    const url = new URL(anchor.getAttribute('href'),response.url);
                    if (url.origin !== origin || !/^\/search(?:\/|$)/.test(url.pathname)) continue;
                    pages.append(control(null,anchor.textContent.trim(),()=>search(term,url.href),''));
                }
                if (pages.childElementCount) results.append(pages);
            } catch (error) {
                if (pending !== request || !sheet.isConnected || query.value.trim() !== term) return;
                const reason = /^HTTP \d+$/.test(error.message) ? error.message : '网络异常或超时';
                status.textContent = `全站搜索失败（${reason}），请稍后重试。`;
                results.append(control(null,'用原站表单搜索',()=>submitSiteSearch(term),'soft'));
            } finally { clearTimeout(timer); }
        }
        query.addEventListener('input',suggest);
        sheet.append(box('line lookup-form',box('grow',query),control(null,'全站搜',run,'solid')),status,results,local);
        query.value = initial;
        query.focus();
        suggest();
        if (initial) run();
    }

    function mast() {
        const {query,run} = searchField(openSearch);
        return box('line mast',control('book','青简阅读','/','brand',true),box('grow'),
            box('line lookup',box('grow',query),control('search','搜索',run,'solid',true)),
            control('search','搜索',openSearch,'icon lookup-trigger'),control('history','阅读历史','/#history'),control('shelf','我的书架','/#shelf'));
    }

    function home() {
        const path = location.pathname;
        if (bookId && document.querySelector('.booktitle')) {
            const book = {id:bookId,name:textAt(document,'.booktitle'),author:textAt(document,'.bookinfo .booktag a')};
            pageBooks = [book];
            const tags = [...document.querySelectorAll('.bookinfo .booktag span')].map(node=>node.textContent.trim());
            const intro = textAt(document,'.bookintro');
            const entries = section(document);
            const startPath = entries[0]?.[0] || localURL(document.querySelector('.bookmore a')?.getAttribute('href'))?.pathname;
            const resume = library[bookId]?.path;
            const shelf = shelfToggle(book,true);
            const sectionInfo = box('stack grow',element('h1',book.name),box('muted',book.author),element('small',tags.join('　')));
            mount();
            reader.append(mast(),box('line detail',cover(book,true),sectionInfo));
            const commands = box('line',shelf);
            if (pathPattern.test(resume || startPath)) commands.prepend(control(null,resume?'继续阅读':'开始阅读',resume || startPath,'solid grow'));
            reader.append(commands);
            if (intro) reader.append(box('intro',intro));
            reader.append(element('h2',`章节目录　${entries.length} 章`));
            showContents(reader,entries);
            return;
        }
        const homePage = path === '/';
        if (!homePage && !Object.hasOwn(channels,sectionName)) return;
        if (homePage && !document.querySelector('#fengtui,.header')) return;
        if (sectionName === 'search' && !document.querySelector('.bookbox,.search-result,.content.book,.result-list,#search-main,.grid') && !/没有找到|未找到|暂无结果|没有符合|搜索结果为空/.test(document.body.textContent)) {
            if (document.querySelector('form:not([name="articlesearch"]),#challenge-running,#challenge-stage')) return;
            mount();
            reader.append(mast(),box('empty','原站没有返回可读取的搜索结果。请稍后重试。',box('',control(null,'返回首页','/','soft'))));
            return;
        }
        const collections = sectionName === 'search' ? [{title:channels.search,books:searchBooks(document)}] : [...document.querySelectorAll(homePage?'#fengtui,#fengyou,#zuixin,#gengxin':'.content.book')]
            .map(group=>({title:textAt(group,'h2'),books:listBooks(group)})).filter(group=>group.books.length);
        if (!collections.length) collections.push({title:channels[sectionName] || '发现小说',books:listBooks(document)});
        pageBooks = collections.flatMap(group=>group.books);
        const groupLinks = selector=>[...document.querySelectorAll(selector)].flatMap(anchor=>{
            const url = localURL(anchor.getAttribute('href'));
            if (!url || !/^\/(?:mulu|quanji|remen|top|search|zuozhe)\//.test(url.pathname)) return [];
            return [control(null,anchor.textContent.trim(),url.pathname+url.search,url.pathname === path?'on':'')];
        });
        const filters = groupLinks('.class a');
        const pages = groupLinks('.pages a');
        mount();
        const render = ()=>{
            closePanel();
            const selected = homePage ? ({'#shelf':'书架','#history':'历史'}[location.hash] || '精选') : channels[sectionName];
            const tabs = box('tabs');
            for (const [title,href] of [['精选','/'],['分类','/mulu/all/1/'],['排行','/top/'],['完本','/quanji/all/1/'],['书架','/#shelf'],['历史','/#history']]) {
                tabs.append(control(null,title,href,title===selected?'on':''));
            }
            reader.replaceChildren(mast(),tabs);
            const recent = Object.values(library).sort((left,right)=>(right.time||0)-(left.time||0));
            if (selected === '书架' || selected === '历史') {
                const books = recent.filter(item=>selected==='书架' ? item.added : item.time);
                reader.append(element('h2',selected==='书架'?'我的书架':'阅读历史'));
                if (books.length) reader.append(bookGrid(books,selected));
                else reader.append(box('empty',icon('book'),box('',selected==='书架'?'还没有收藏的书':'读过的书会留在这里'),control(null,'去书城看看','/','solid')));
            } else {
                if (homePage) {
                    const resume = recent.find(item=>item.time && pathPattern.test(item.path));
                    const featured = resume || collections[0]?.books[0];
                    if (featured) {
                        const banner = link('',resume ? resume.path : `/xiaoshuo/${featured.id}/`);
                        banner.className = 'feature';
                        banner.append(landscape(),box('stack',element('small',resume?'继续上次阅读':'今日荐读'),element('h1',featured.name),
                            element('small',resume ? `${resume.chapter}　${resume.percent || 0}%` : featured.author),
                            !resume && featured.intro && box('clamp blurb',featured.intro),box('solid line',resume?'继续阅读':'查看作品',icon('right'))));
                        reader.append(banner);
                    }
                }
                if (filters.length) reader.append(box('filter',...filters));
                for (const group of collections) {
                    reader.append(element('h2',group.title || selected));
                    reader.append(group.books.length ? bookGrid(group.books) : box('empty','没有找到作品',box('',control(null,'重新搜索',openSearch,'soft'))));
                }
                if (pages.length) reader.append(box('filter',...pages));
            }
        };
        if (homePage) window.addEventListener('hashchange',()=>{render();window.scrollTo(0,0);});
        render();
    }

    function setNavigation(previous, next, paging = false) {
        const index = link('书页/目录', directory);
        index.id = 'linkIndex';
        const back = paging && previous?.id === chapterId ? previous.path : chapterStart(previous);
        const forward = paging && next?.id === chapterId ? next.path : chapterStart(next);
        keys.ArrowLeft = back;
        keys.ArrowRight = forward;
        nav.replaceChildren(
            link(!back ? '书首页' : previous.id === chapterId ? '上一页' : '上一章', back || directory),
            index,
            link(!forward ? '返回目录' : next.id === chapterId ? '下一页' : '下一章', forward || directory)
        );
    }

    function keyboard(event) {
        if (overlay || !Object.hasOwn(keys, event.key) || event.isComposing || event.altKey || event.ctrlKey ||
            event.shiftKey || event.metaKey || event.composedPath()[0].isContentEditable ||
            event.composedPath()[0].closest?.('input,textarea,select,button,a')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const path = keys[event.key];
        if (event.type === 'keydown' && !event.repeat && path && !switchChapter(path)) location.assign(path);
    }

    let articleTitle;
    let book;
    let ready = false;
    let restored = false;
    let clock;
    let marker;
    const meter = box('meter');
    const progressLabel = element('span','进度');
    const theme = button('',()=>{prefs.dark=!prefs.dark;applySettings();});
    const previousRead = library[bookId];
    const requested = location.hash.match(/^#p(\d+)$/);
    let resumeIndex = requested ? Number(requested[1]) : previousRead?.path === firstPath ? previousRead.position || 0 : 0;
    function position() {
        let low = 0;
        let high = body.children.length-1;
        while (low<high) {
            const middle = (low+high)>>1;
            if (body.children[middle].getBoundingClientRect().bottom < 86) low = middle+1;
            else high = middle;
        }
        return low;
    }
    function goTo(index) {
        const paragraph = body.children[index];
        if (!paragraph) return;
        window.scrollTo(0,index ? window.scrollY+paragraph.getBoundingClientRect().top-82 : 0);
    }
    function percent() {
        const span = Math.max(1,document.documentElement.scrollHeight-innerHeight);
        return Math.max(0,Math.min(100,Math.round(window.scrollY/span*100)));
    }
    function remember() {
        if (!book || !restored || !body.childElementCount || !reader.isConnected) return;
        setBook(bookId,{...book,path:firstPath,chapter:articleTitle,time:Date.now(),position:position(),percent:percent()});
    }
    function refreshProgress() {
        meter.style.setProperty('--progress',`${percent()}%`);
        progressLabel.textContent = ready?`${percent()}%`:'进度';
        const pinned = library[bookId]?.marks?.some(mark=>mark.path===firstPath && mark.position===position());
        marker.classList.toggle('on',!!pinned);
        marker.querySelector('path').setAttribute('fill',pinned?'currentColor':'none');
        clearTimeout(clock);
        clock = setTimeout(remember,400);
        if (ready && !pendingChapter && !warmChapter && prefs.optInPreload && percent() >= 80 &&
            !document.hidden && !navigator.connection?.saveData && keys.ArrowRight && nav.lastElementChild.textContent === '下一章') {
            warmChapter = requestChapter(keys.ArrowRight);
        }
    }
    function restore() {
        if (!restored && (ready || !resumeIndex || body.childElementCount > resumeIndex+3)) {
            restored = true;
            if (resumeIndex && window.scrollY < 40) goTo(Math.min(resumeIndex,body.childElementCount-1));
            remember();
        }
        refreshProgress();
    }
    function pin() {
        const index = position();
        if (!body.children[index]) return;
        const marks = library[bookId]?.marks || [];
        const found = marks.findIndex(mark=>mark.path===firstPath && mark.position===index);
        if (found>=0) marks.splice(found,1);
        else marks.unshift({path:firstPath,chapter:articleTitle,position:index,excerpt:body.children[index].textContent.slice(0,65)});
        setBook(bookId,{...book,marks});
        toast(found>=0?'已移除书签':'已在当前段落添加书签');
        refreshProgress();
    }
    function marksPanel() {
        const sheet = panel('本书书签');
        const marks = library[bookId]?.marks || [];
        if (!marks.length) sheet.append(box('empty','轻点阅读页右上角的书签图标，标记当前段落。'));
        for (const mark of marks) {
            const jump = mark.path === firstPath ? button('',()=>{closePanel();goTo(mark.position);}) : link('',mark.path+'#p'+mark.position);
            jump.className = 'entry';
            jump.append(box('stack',element('strong',mark.chapter),element('small',mark.excerpt)));
            sheet.append(box('line ct-book-row',jump,control('close','移除书签',()=>{
                setBook(bookId,{marks:marks.filter(item=>item!==mark)});marksPanel();refreshProgress();
            })));
        }
    }
    function applySettings() {
        const root = document.documentElement;
        root.dataset.tone = prefs.tone;
        root.classList.toggle('ct-dark',prefs.dark);
        reader.style.setProperty('--ct-size',prefs.size+'px');
        reader.style.setProperty('--leading',String(prefs.leading));
        reader.style.setProperty('--face',prefs.serif?'var(--song)':'system-ui');
        theme.replaceChildren(icon(prefs.dark?'sun':'moon'),prefs.dark?'日间':'夜间');
        save('prefs',prefs);
    }
    function settings() {
        const sheet = panel('阅读设置');
        const options = box('');
        sheet.append(options);
        function change(fields) {
            const index = position();
            Object.assign(prefs,fields);
            if (fields.optInPreload === false) discardWarmChapter();
            applySettings();
            render();
            goTo(index);
            refreshProgress();
        }
        function choices(title,key,values) {
            const row = box('line setting',box('grow',title));
            for (const [name,value] of values) row.append(control(null,name,()=>change(key==='tone'?{tone:value,dark:false}:{[key]:value}),prefs[key]===value?'on':''));
            return row;
        }
        function render() {
            options.replaceChildren(box('line setting',box('grow','字号'),button('字 −',()=>change({size:Math.max(14,prefs.size-2)})),element('strong',prefs.size),button('字 +',()=>change({size:Math.min(36,prefs.size+2)}))),
                choices('字体','serif',[['黑体',false],['宋体',true]]),choices('行距','leading',[['紧凑',1.55],['标准',1.9],['宽松',2.25]]),
                choices('纸张','tone',[['白纸','white'],['米黄','rice'],['青绿','leaf']]),
                choices('读到 80% 时预读下一章','optInPreload',[['开',true],['关',false]]));
        }
        render();
    }
    function progressPanel() {
        const sheet = panel('本章进度');
        const slider = element('input');
        const value = element('strong',`${percent()}%`);
        Object.assign(slider,{type:'range',min:'0',max:'100',value:String(percent())});
        slider.setAttribute('aria-label','章节进度');
        slider.oninput = ()=>{value.textContent = slider.value+'%';};
        const seek = ratio=>{closePanel();window.scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*ratio/100);};
        sheet.append(box('line setting',slider,value),box('line',control(null,'回到章首',()=>seek(0),'soft'),control(null,'跳转',()=>seek(slider.value),'solid grow')));
    }
    let warmChapter;
    let pendingChapter;
    let chapterSession = new AbortController();
    const recentPositions = new Map();

    function requestChapter(path) {
        const controller = new AbortController();
        const result = loadPage(path,controller.signal).then(page=>{
            if (!page.title || page.number !== 1 || page.total < 1 || page.total > 50) return null;
            return page;
        }).catch(()=>null);
        return {path,controller,result};
    }

    function discardWarmChapter() {
        warmChapter?.controller.abort();
        warmChapter = null;
    }

    function switchChapter(raw,traversing = false) {
        const destination = chapterPath(raw);
        if (!destination || destination.page !== 1 || !book) return false;
        const path = `${bookPath}${destination.id}.html`;
        const hash = localURL(raw).hash.match(/^#p(\d+)$/);
        if (!traversing && pendingChapter?.path === path) return true;
        pendingChapter?.controller.abort();
        pendingChapter = null;
        closePanel();
        reader.removeAttribute('aria-busy');
        if (path === firstPath) {
            goTo(hash ? Number(hash[1]) : traversing ? recentPositions.get(path) || 0 : 0);
            return true;
        }
        if (warmChapter?.path !== path) discardWarmChapter();
        const task = warmChapter || requestChapter(path);
        warmChapter = null;
        pendingChapter = task;
        reader.setAttribute('aria-busy','true');
        displayChapter(task,destination.id,hash,traversing);
        return true;
    }

    async function displayChapter(task,id,hash,traversing) {
        const active = await task.result;
        if (pendingChapter !== task) return;
        pendingChapter = null;
        reader.removeAttribute('aria-busy');
        if (!active) {
            if (traversing) location.reload();
            else toast('章节加载失败，已保留当前页，请重试');
            return;
        }
        remember();
        recentPositions.set(firstPath,position());
        if (!traversing) history.pushState(null,'',task.path + (hash?.[0] || ''));
        chapterSession.abort();
        chapterSession = new AbortController();
        chapterId = id;
        firstPath = task.path;
        pageNumber = 1;
        resumeIndex = hash ? Number(hash[1]) : traversing ? recentPositions.get(firstPath) || 0 : 0;
        restored = false;
        ready = false;
        articleTitle = active.title;
        document.title = `${articleTitle} · ${book.name}`;
        closePanel();
        reader.classList.remove('quiet');
        reader.querySelector('.chapter').replaceChildren(articleTitle,label);
        body.replaceChildren();
        window.scrollTo(0,0);
        showChapter(active,active.previous,active.next);
    }

    function buildReader(title) {
        articleTitle = title;
        const name = textAt(document,'.breadcrumb a[href*="/xiaoshuo/"]') || previousRead?.name || document.title.split('_')[0];
        book = {name,author:previousRead?.author || ''};
        mount(true);
        applySettings();
        marker = control('mark','切换段落书签',pin);
        const toolbar = box('line bar',control('back','作品详情',directory),box('trim grow',name),control('search','搜索',openSearch),shelfToggle({id:bookId,...book}),marker,control('shelf','书架','/#shelf'));
        const heading = element('h1', title);
        heading.className = 'chapter';
        heading.append(label);
        const tip = element('p', '← 向前　　回车 返回目录　　→ 向后');
        tip.className = 'ct-hint';
        const progress = button('',progressPanel);
        progress.setAttribute('aria-label','阅读进度');
        progress.append(icon('sliders'),progressLabel);
        const tools = box('tools',control('list','目录',contents,'',true),control('mark','书签',marksPanel,'',true),progress,control('font','设置',settings,'',true),theme);
        reader.append(toolbar,heading,body,nav,tip,box('dock',meter,tools));
        history.scrollRestoration = 'manual';
        window.addEventListener('popstate',()=>{
            if (!switchChapter(location.href,true)) location.reload();
        });
        window.addEventListener('keydown', keyboard, true);
        window.addEventListener('keyup', keyboard, true);
        window.addEventListener('scroll',refreshProgress,{passive:true});
        window.addEventListener('pagehide',()=>{
            remember();
            discardWarmChapter();
            pendingChapter?.controller.abort();
            pendingChapter = null;
            reader.removeAttribute('aria-busy');
        });
        document.addEventListener('visibilitychange',()=>{if(document.hidden) remember();});
    }

    async function combine(active, pages) {
        const signal = chapterSession.signal;
        try {
            while (pages.length < active.total) {
                const number = pages.length + 1;
                let path = firstPath;
                if (pages.length) {
                    const last = pages.at(-1);
                    if (last.nextLabel !== '下一页' || last.next?.id !== chapterId || last.next.page !== number) {
                        throw new Error('分页链接异常');
                    }
                    path = last.next.path;
                }
                label.textContent = `（合并中 ${number}/${active.total}）`;
                const page = number === pageNumber ? active : await loadPage(path,signal);
                if (signal.aborted) return;
                if (page.number !== number || page.total !== active.total || page.title !== active.title) {
                    throw new Error('章节不匹配');
                }
                pages.push(page);
                if (pageNumber === 1 && number > 1) {
                    appendPage(page);
                    restore();
                    if (number < active.total) {
                        const valid = page.next?.id === chapterId && page.next.page === number + 1;
                        setNavigation(active.previous, valid ? page.next : null, true);
                    }
                }
            }
            const last = pages.at(-1);
            if (last.nextLabel === '下一页' || (last.nextLabel === '下一章' && !chapterStart(last.next))) {
                throw new Error('无法确认下一章');
            }
            if (pageNumber !== 1) {
                body.replaceChildren();
                pages.forEach(appendPage);
            }
            label.textContent = `${pages.length} 页已合并　${body.textContent.length.toLocaleString()} 字`;
            setNavigation(pages[0].previous, last.next);
            ready = true;
            restore();
            reader.querySelector('.ct-hint').textContent = '← 上一章　　回车 返回目录　　→ 下一章';
        } catch (error) {
            if (signal.aborted) return;
            const shown = pageNumber === 1 ? Math.max(1, pages.length) : active.number;
            label.textContent = `第 ${shown}/${active.total} 页 · ${error.message} `;
            const retry = button('重试', () => {
                if (pages.length === active.total || error.message === '分页链接异常') location.reload();
                else combine(active, pages);
            });
            retry.id = 'ct-retry';
            label.append(retry);
        }
    }

    function start() {
        if (!current) return home();
        const heading = document.querySelector('#acontent h1');
        if (!heading || !document.getElementById('booktxthtml') || !document.getElementById('linkIndex')) return;
        const active = readPage(document);
        const previous = active?.previous || destination(document, false);
        const next = active?.next || destination(document, true);
        buildReader(active?.title || heading.textContent.trim());
        showChapter(active,previous,next);
    }

    function showChapter(active,previous,next) {
        if (active && active.number < active.total && (next?.id !== chapterId || next.page !== pageNumber + 1)) {
            next = null;
        }
        setNavigation(previous, next, true);
        if (!active || active.number !== pageNumber || active.total < pageNumber || active.total > 50) {
            label.textContent = '正文或页码加载异常，请检查本站的脚本拦截。';
            const retry = button('刷新重试', () => location.reload());
            retry.id = 'ct-retry';
            label.append(retry);
            return;
        }
        appendPage(active);
        ready = active.total === 1;
        if (ready) label.textContent = `${body.textContent.length.toLocaleString()} 字`;
        if (pageNumber === 1) restore();
        if (active.total > 1) combine(active, []);
    }

    window.addEventListener('pageshow',event=>{
        if (!event.persisted) return;
        if (!current) { location.reload(); return; }
        Object.assign(library,store('books',{}));
        Object.assign(prefs,store('prefs',prefs));
        applySettings();
        refreshProgress();
    });
    function displayPage() {
        try { start(); }
        finally { reveal(); }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', displayPage, { once: true });
    else displayPage();
})();
