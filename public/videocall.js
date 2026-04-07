/**
 * ══════════════════════════════════════════════════════════════════
 *  videocall.js — Strangr. Video Call Module
 *
 *  DROP THIS into /public/ alongside script.js.
 *  ADD this to index.html just before </body>:
 *    <script src="videocall.js"></script>
 *
 *  Assumes `socket`, `showToast()` are globals from script.js.
 *  WebRTC: P2P via STUN. Socket.IO = signaling relay only.
 * ══════════════════════════════════════════════════════════════════
 */
"use strict";

(function VideoCallModule() {

  /* ─── Constants ──────────────────────────────────────────────── */
  const EMOJI_DURATION_MS = 4000;
  const RECENT_EMOJI_KEY  = "strangr_recent_emojis";
  const MAX_RECENT        = 8;
  const ICE_SERVERS       = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ];
  const EMOJI_LIST = [
    "😂","😍","🔥","👋","😎","🤔","❤️","💀","🙏","😭",
    "👀","💯","🤣","😊","🥲","😤","🫡","🫶","💪","🎉",
    "🤯","😏","👁️","🫠","😴","🥶","🤡","👻","🫣","💔",
  ];

  /* ─── State ──────────────────────────────────────────────────── */
  let callState       = "idle"; // idle | requesting | incoming | active
  let peerConn        = null;
  let localStream     = null;
  let isCaller        = false;
  let micOn           = true;
  let camOn           = true;
  let emojiTimer      = null;
  let requestStatusEl = null;  // status text inside request bubble

  /* ─── CSS ────────────────────────────────────────────────────── */
  function injectCSS() {
    const s = document.createElement("style");
    s.textContent = `
      /* Video call trigger button */
      #btnVideoCall{color:var(--text-2,#666);transition:color .2s,opacity .2s}
      #btnVideoCall:not(:disabled):hover{color:var(--accent,#6c63ff)}
      #btnVideoCall:disabled{opacity:.3;cursor:not-allowed}
      #btnVideoCall.vc-live{color:#4ade80}

      /* Incoming overlay */
      #vcIncoming{position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.55);
        display:flex;align-items:center;justify-content:center;
        backdrop-filter:blur(5px);opacity:0;pointer-events:none;transition:opacity .25s}
      #vcIncoming.show{opacity:1;pointer-events:all}
      .vci-card{background:var(--surface,#fff);border-radius:20px;padding:32px 36px;
        text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.25);max-width:320px;width:90%;
        animation:vcScaleIn .3s cubic-bezier(.34,1.56,.64,1)}
      .vci-ring{width:62px;height:62px;border-radius:50%;margin:0 auto 16px;
        background:rgba(108,99,255,.12);display:flex;align-items:center;justify-content:center;
        color:var(--accent,#6c63ff);animation:vcPulse 1.5s ease infinite}
      .vci-title{font-size:17px;font-weight:600;color:var(--text-1,#111);margin:0 0 5px}
      .vci-sub{font-size:13px;color:var(--text-2,#777);margin:0 0 22px}
      .vci-btns{display:flex;gap:10px;justify-content:center}
      .vc-btn{padding:10px 26px;border-radius:100px;border:none;cursor:pointer;
        font-size:14px;font-weight:600;transition:transform .12s,box-shadow .15s}
      .vc-btn:active{transform:scale(.95)}
      .vc-btn-accept{background:#4ade80;color:#052e16;box-shadow:0 4px 12px rgba(74,222,128,.4)}
      .vc-btn-accept:hover{box-shadow:0 6px 18px rgba(74,222,128,.55)}
      .vc-btn-decline{background:var(--surface-2,#f0f0f0);color:var(--text-2,#666)}

      /* Request bubble widget inside chat */
      .vc-req-bubble{background:var(--surface-2,#f5f5f5);
        border:1.5px solid var(--border,#e0e0e0);border-radius:14px;
        padding:13px 15px;display:flex;align-items:center;gap:11px;max-width:270px}
      .vc-req-icon{width:38px;height:38px;border-radius:50%;
        background:rgba(108,99,255,.1);display:flex;align-items:center;justify-content:center;
        color:var(--accent,#6c63ff);flex-shrink:0}
      .vc-req-label{font-size:13px;font-weight:600;color:var(--text-1,#111);margin:0 0 2px}
      .vc-req-sub{font-size:11px;color:var(--text-2,#888);margin:0}
      .vc-req-status{font-size:11px;font-weight:600;margin:5px 0 0}
      .vc-req-status.accepted{color:#4ade80}
      .vc-req-status.declined{color:#f87171}

      /* ── Main video screen ───────────────────────────────────── */
      #vcScreen{position:fixed;inset:0;z-index:8000;background:#0a0a0f;
        display:flex;opacity:0;pointer-events:none;transition:opacity .35s ease}
      #vcScreen.show{opacity:1;pointer-events:all}

      /* Left panel */
      .vc-left{width:270px;flex-shrink:0;display:flex;flex-direction:column;
        gap:8px;padding:12px;background:#0d0d15}
      .vc-vid-wrap{position:relative;border-radius:14px;overflow:hidden;background:#1a1a2e;flex:1}
      .vc-vid-wrap.remote{flex:2}
      .vc-vid{width:100%;height:100%;object-fit:cover;display:block}
      .vc-nametag{position:absolute;bottom:8px;left:10px;background:rgba(0,0,0,.55);
        color:#fff;font-size:11px;font-weight:500;padding:3px 8px;border-radius:100px;
        backdrop-filter:blur(4px)}
      /* Emoji on remote video corner (mobile) */
      .vc-emoji-corner{position:absolute;bottom:10px;right:10px;font-size:38px;
        pointer-events:none;opacity:0;transform:scale(.5);
        transition:opacity .3s ease,transform .3s cubic-bezier(.34,1.56,.64,1)}
      .vc-emoji-corner.show{opacity:1;transform:scale(1)}

      /* Controls */
      .vc-controls{display:flex;gap:8px;padding:10px 0 2px;justify-content:center}
      .vc-ctrl{display:flex;flex-direction:column;align-items:center;gap:4px;
        background:rgba(255,255,255,.08);border:none;border-radius:13px;
        color:#e0e0e0;padding:10px 13px;cursor:pointer;font-size:10px;font-family:inherit;
        transition:background .2s,transform .1s,color .2s}
      .vc-ctrl:hover{background:rgba(255,255,255,.14)}
      .vc-ctrl:active{transform:scale(.93)}
      .vc-ctrl.muted{background:rgba(248,113,113,.15);color:#f87171}
      .vc-ctrl.end{background:rgba(239,68,68,.2);color:#f87171}
      .vc-ctrl.end:hover{background:rgba(239,68,68,.35)}

      /* Emoji column */
      .vc-emoji-col{width:58px;flex-shrink:0;display:flex;flex-direction:column;
        align-items:center;padding:14px 0;background:#0d0d15;
        border-left:1px solid rgba(255,255,255,.05);border-right:1px solid rgba(255,255,255,.05);
        position:relative}
      .vc-emoji-trigger{background:rgba(255,255,255,.08);border:none;border-radius:12px;
        width:40px;height:40px;cursor:pointer;font-size:21px;
        transition:transform .15s,background .2s;display:flex;align-items:center;justify-content:center}
      .vc-emoji-trigger:hover{transform:scale(1.12);background:rgba(255,255,255,.14)}
      .vc-emoji-panel{position:absolute;left:66px;top:10px;background:#1a1a2e;
        border:1px solid rgba(255,255,255,.1);border-radius:16px;padding:12px;
        width:215px;box-shadow:0 12px 40px rgba(0,0,0,.5);z-index:100;display:none}
      .vc-emoji-panel.open{display:block;animation:vcFadeIn .18s ease}
      .vc-emoji-recent{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px}
      .vc-emoji-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:4px}
      .vc-emo{background:none;border:none;font-size:20px;cursor:pointer;border-radius:8px;
        padding:4px;transition:transform .12s,background .14s;line-height:1}
      .vc-emo:hover{transform:scale(1.25);background:rgba(255,255,255,.1)}

      /* Chat panel */
      .vc-chat-col{flex:1;display:flex;flex-direction:column;background:#0f0f1a;min-width:0;position:relative}
      .vc-chat-hdr{padding:13px 17px;font-size:12px;font-weight:600;color:rgba(255,255,255,.45);
        letter-spacing:.06em;text-transform:uppercase;border-bottom:1px solid rgba(255,255,255,.06)}
      .vc-msgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:6px}
      .vc-msgs::-webkit-scrollbar{width:4px}
      .vc-msgs::-webkit-scrollbar-thumb{background:rgba(255,255,255,.12);border-radius:4px}
      .vc-msg{max-width:80%;padding:8px 12px;border-radius:14px;font-size:13px;
        line-height:1.4;word-break:break-word;animation:vcMsgIn .2s ease}
      .vc-msg.you{align-self:flex-end;background:var(--accent,#6c63ff);color:#fff;border-bottom-right-radius:4px}
      .vc-msg.them{align-self:flex-start;background:rgba(255,255,255,.09);color:rgba(255,255,255,.85);border-bottom-left-radius:4px}
      .vc-typing-bar{padding:6px 13px;display:flex;align-items:center;gap:7px;
        font-size:12px;color:rgba(255,255,255,.4);display:none}
      .vc-typing-bar.show{display:flex}
      .vc-input-row{display:flex;gap:8px;align-items:flex-end;padding:11px;
        border-top:1px solid rgba(255,255,255,.06)}
      .vc-input{flex:1;resize:none;background:rgba(255,255,255,.07);
        border:1px solid rgba(255,255,255,.1);border-radius:12px;
        color:#e0e0e0;padding:8px 12px;font-size:13px;font-family:inherit;
        outline:none;max-height:80px;overflow-y:auto;transition:border-color .2s}
      .vc-input:focus{border-color:rgba(108,99,255,.5)}
      .vc-input::placeholder{color:rgba(255,255,255,.25)}
      .vc-send{background:var(--accent,#6c63ff);border:none;border-radius:10px;
        color:#fff;padding:8px 12px;cursor:pointer;display:flex;align-items:center;
        justify-content:center;transition:opacity .2s,transform .1s}
      .vc-send:hover{opacity:.82}
      .vc-send:active{transform:scale(.93)}

      /* Emoji overlay — desktop center of chat */
      #vcEmojiOverlay{position:absolute;top:50%;left:50%;
        transform:translate(-50%,-50%) scale(.5);
        font-size:72px;pointer-events:none;z-index:50;
        opacity:0;transition:opacity .35s ease,transform .3s cubic-bezier(.34,1.56,.64,1)}
      #vcEmojiOverlay.show{opacity:1;transform:translate(-50%,-50%) scale(1)}
      #vcEmojiOverlay.hide{opacity:0;transform:translate(-50%,-50%) scale(.8)}

      /* Mobile bottom bar */
      .vc-mob-bar{display:none;position:fixed;bottom:0;left:0;right:0;
        background:rgba(13,13,21,.96);backdrop-filter:blur(10px);
        padding:10px 16px 20px;justify-content:space-around;align-items:center;
        border-top:1px solid rgba(255,255,255,.08);z-index:100}
      .vc-mob-emoji-panel{position:fixed;bottom:82px;left:50%;transform:translateX(-50%);
        background:#1a1a2e;border:1px solid rgba(255,255,255,.1);border-radius:16px;
        padding:14px;width:min(320px,92vw);box-shadow:0 -8px 40px rgba(0,0,0,.6);
        z-index:200;display:none}
      .vc-mob-emoji-panel.open{display:block;animation:vcFadeIn .18s ease}

      /* Responsive */
      @media(max-width:640px){
        #vcScreen{flex-direction:column}
        .vc-left{width:100%;padding:8px;background:#0a0a0f;flex:1}
        .vc-controls,.vc-emoji-col,.vc-chat-col{display:none}
        .vc-mob-bar{display:flex}
        .vc-vid-wrap.remote{flex:1.4}
        .vc-vid-wrap{flex:1}
      }

      /* Keyframes */
      @keyframes vcFadeIn{from{opacity:0}to{opacity:1}}
      @keyframes vcScaleIn{from{transform:scale(.84);opacity:0}to{transform:scale(1);opacity:1}}
      @keyframes vcPulse{0%,100%{box-shadow:0 0 0 0 rgba(108,99,255,.4)}50%{box-shadow:0 0 0 10px rgba(108,99,255,0)}}
      @keyframes vcMsgIn{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}
    `;
    document.head.appendChild(s);
  }

  /* ─── HTML ───────────────────────────────────────────────────── */
  function injectHTML() {
    // 1. Video call trigger button — into .input-actions
    const actions = document.querySelector(".input-actions");
    if (actions) {
      const btn = document.createElement("button");
      btn.id = "btnVideoCall";
      btn.className = "ci-btn";
      btn.disabled = true;
      btn.title = "Start video call";
      btn.setAttribute("aria-label", "Start video call");
      btn.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>`;
      const skip = document.getElementById("skipBtn");
      skip ? actions.insertBefore(btn, skip) : actions.appendChild(btn);
      btn.addEventListener("click", onStartRequest);
    }

    // 2. Incoming overlay
    document.body.insertAdjacentHTML("beforeend", `
      <div id="vcIncoming" role="dialog" aria-label="Video call request">
        <div class="vci-card">
          <div class="vci-ring">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>
          </div>
          <p class="vci-title">Video call request</p>
          <p class="vci-sub">Your stranger wants to video chat</p>
          <div class="vci-btns">
            <button class="vc-btn vc-btn-accept" id="vcAccept">Accept</button>
            <button class="vc-btn vc-btn-decline" id="vcDecline">Decline</button>
          </div>
        </div>
      </div>
    `);

    // 3. Main video screen
    document.body.insertAdjacentHTML("beforeend", `
      <div id="vcScreen" role="main" aria-label="Video call">
        <!-- Left: videos + controls (desktop) -->
        <div class="vc-left">
          <div class="vc-vid-wrap remote">
            <video id="vcRemote" class="vc-vid" autoplay playsinline></video>
            <div class="vc-nametag">Stranger</div>
            <div class="vc-emoji-corner" id="vcEmojiCorner"></div>
          </div>
          <div class="vc-vid-wrap">
            <video id="vcLocal" class="vc-vid" autoplay playsinline muted></video>
            <div class="vc-nametag">You</div>
          </div>
          <div class="vc-controls">
            <button class="vc-ctrl" id="vcMic" aria-label="Mic">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>
              <span>Mic</span>
            </button>
            <button class="vc-ctrl" id="vcCam" aria-label="Camera">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>
              <span>Cam</span>
            </button>
            <button class="vc-ctrl end" id="vcEnd" aria-label="End call">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07C9.44 17.22 7.76 15.54 6.46 13.5A19.79 19.79 0 0 1 3.39 4.85 2 2 0 0 1 5.36 3h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L9.34 10.9"/><line x1="23" y1="1" x2="1" y2="23"/></svg>
              <span>End</span>
            </button>
          </div>
        </div>

        <!-- Center: emoji column (desktop) -->
        <div class="vc-emoji-col">
          <button class="vc-emoji-trigger" id="vcEmojiBtn" aria-label="Send emoji">😊</button>
          <div class="vc-emoji-panel" id="vcEmojiPanel">
            <div class="vc-emoji-recent" id="vcEmojiRecent"></div>
            <div class="vc-emoji-grid" id="vcEmojiGrid"></div>
          </div>
        </div>

        <!-- Right: chat panel (desktop) -->
        <div class="vc-chat-col">
          <div class="vc-chat-hdr">Chat</div>
          <div class="vc-msgs" id="vcMsgs"></div>
          <div class="vc-typing-bar" id="vcTyping">
            <div class="typing-dots"><span></span><span></span><span></span></div>
            <span>typing…</span>
          </div>
          <div class="vc-input-row">
            <textarea class="vc-input" id="vcInput" placeholder="Message…" rows="1" maxlength="500"></textarea>
            <button class="vc-send" id="vcSend">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
            </button>
          </div>
          <!-- Emoji overlay centered on chat -->
          <div id="vcEmojiOverlay"></div>
        </div>

        <!-- Mobile bottom bar -->
        <div class="vc-mob-bar">
          <button class="vc-ctrl" id="vcMicMob"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg></button>
          <button class="vc-ctrl" id="vcCamMob"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg></button>
          <button class="vc-ctrl" id="vcEmojiMobBtn" style="font-size:19px">😊</button>
          <button class="vc-ctrl end" id="vcEndMob"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07C9.44 17.22 7.76 15.54 6.46 13.5A19.79 19.79 0 0 1 3.39 4.85 2 2 0 0 1 5.36 3h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L9.34 10.9"/><line x1="23" y1="1" x2="1" y2="23"/></svg></button>
        </div>
        <!-- Mobile emoji panel -->
        <div class="vc-mob-emoji-panel" id="vcEmojiMobPanel">
          <div class="vc-emoji-recent" id="vcEmojiRecentMob"></div>
          <div class="vc-emoji-grid" id="vcEmojiGridMob"></div>
        </div>
      </div>
    `);
  }

  /* ─── Emoji helpers ──────────────────────────────────────────── */
  function getRecent() {
    try { return JSON.parse(localStorage.getItem(RECENT_EMOJI_KEY) || "[]"); }
    catch { return []; }
  }
  function pushRecent(e) {
    let r = getRecent().filter(x => x !== e);
    r.unshift(e);
    localStorage.setItem(RECENT_EMOJI_KEY, JSON.stringify(r.slice(0, MAX_RECENT)));
  }

  function buildPanel(gridId, recentId) {
    const grid   = document.getElementById(gridId);
    const recent = document.getElementById(recentId);
    if (!grid) return;
    grid.innerHTML = "";
    EMOJI_LIST.forEach(e => {
      const b = document.createElement("button");
      b.className = "vc-emo"; b.textContent = e;
      b.addEventListener("click", () => sendEmoji(e));
      grid.appendChild(b);
    });
    if (!recent) return;
    recent.innerHTML = "";
    getRecent().forEach(e => {
      const b = document.createElement("button");
      b.className = "vc-emo"; b.textContent = e;
      b.addEventListener("click", () => sendEmoji(e));
      recent.appendChild(b);
    });
  }

  function rebuildPanels() {
    buildPanel("vcEmojiGrid", "vcEmojiRecent");
    buildPanel("vcEmojiGridMob", "vcEmojiRecentMob");
  }

  function closePanels() {
    document.getElementById("vcEmojiPanel")?.classList.remove("open");
    document.getElementById("vcEmojiMobPanel")?.classList.remove("open");
  }

  function sendEmoji(emoji) {
    pushRecent(emoji);
    rebuildPanels();
    closePanels();
    displayEmoji(emoji);
    socket.emit("videoEmoji", { emoji });
  }

  function displayEmoji(emoji) {
    const mobile = window.innerWidth <= 640;
    clearTimeout(emojiTimer);

    if (mobile) {
      const corner = document.getElementById("vcEmojiCorner");
      if (!corner) return;
      corner.textContent = emoji;
      corner.classList.add("show");
      emojiTimer = setTimeout(() => corner.classList.remove("show"), EMOJI_DURATION_MS);
    } else {
      const ov = document.getElementById("vcEmojiOverlay");
      if (!ov) return;
      ov.textContent = emoji;
      ov.classList.remove("hide");
      void ov.offsetHeight; // reflow
      ov.classList.add("show");
      emojiTimer = setTimeout(() => {
        ov.classList.remove("show");
        ov.classList.add("hide");
        setTimeout(() => ov.classList.remove("hide"), 400);
      }, EMOJI_DURATION_MS);
    }
  }

  /* ─── WebRTC ─────────────────────────────────────────────────── */
  async function getStream() {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      const lv = document.getElementById("vcLocal");
      if (lv) lv.srcObject = localStream;
      return true;
    } catch {
      showToast?.("Camera/mic access denied.", "error");
      return false;
    }
  }

  function buildPeer() {
    peerConn = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    localStream?.getTracks().forEach(t => peerConn.addTrack(t, localStream));

    peerConn.ontrack = e => {
      const rv = document.getElementById("vcRemote");
      if (rv) rv.srcObject = e.streams[0];
    };

    peerConn.onicecandidate = e => {
      if (e.candidate) socket.emit("rtcIceCandidate", { candidate: e.candidate });
    };

    peerConn.onconnectionstatechange = () => {
      if (["disconnected","failed","closed"].includes(peerConn?.connectionState)) endCall(false);
    };
  }

  async function doOffer() {
    buildPeer();
    const offer = await peerConn.createOffer();
    await peerConn.setLocalDescription(offer);
    socket.emit("rtcOffer", { offer });
  }

  /* ─── Call flow ──────────────────────────────────────────────── */
  function onStartRequest() {
    if (callState !== "idle") return;
    callState = "requesting";
    isCaller  = true;
    document.getElementById("btnVideoCall")?.classList.add("vc-live");
    socket.emit("videoCallRequest");
    addRequestBubble("you");
  }

  function addRequestBubble(side) {
    const msgs = document.getElementById("messages");
    if (!msgs) return;
    const el = document.createElement("div");
    el.className = `msg ${side}`;
    el.innerHTML = `
      <div class="msg-inner">
        <div class="vc-req-bubble">
          <div class="vc-req-icon">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>
          </div>
          <div>
            <p class="vc-req-label">Video call request</p>
            <p class="vc-req-sub" id="vcReqSub">Waiting…</p>
            <p class="vc-req-status" id="vcReqStatus"></p>
          </div>
        </div>
      </div>`;
    msgs.appendChild(el);
    msgs.scrollTop = msgs.scrollHeight;
    requestStatusEl = document.getElementById("vcReqStatus");
  }

  function setRequestStatus(st) {
    const sub = document.getElementById("vcReqSub");
    if (sub) sub.style.display = "none";
    if (!requestStatusEl) return;
    requestStatusEl.textContent = st === "accepted" ? "✓ Accepted" : "✗ Declined";
    requestStatusEl.className   = `vc-req-status ${st}`;
  }

  async function openCallScreen() {
    callState = "active";
    const ok = await getStream();
    if (!ok) { endCall(false); return; }

    const scr = document.getElementById("vcScreen");
    scr?.classList.add("show");
    const msgs = document.getElementById("vcMsgs");
    if (msgs) msgs.innerHTML = "";
    rebuildPanels();

    if (isCaller) setTimeout(doOffer, 500);
  }

  function endCall(notify = true) {
    if (callState === "idle") return;
    callState = "idle";
    isCaller  = false;
    peerConn?.close(); peerConn = null;
    localStream?.getTracks().forEach(t => t.stop()); localStream = null;
    const rv = document.getElementById("vcRemote");
    const lv = document.getElementById("vcLocal");
    if (rv) rv.srcObject = null;
    if (lv) lv.srcObject = null;
    document.getElementById("vcScreen")?.classList.remove("show");
    document.getElementById("btnVideoCall")?.classList.remove("vc-live");
    closePanels();
    if (notify) socket.emit("videoCallEnd");
  }

  /* ─── In-call chat ───────────────────────────────────────────── */
  function vcSend() {
    const inp = document.getElementById("vcInput");
    const text = inp?.value.trim();
    if (!text) return;
    socket.emit("message", text);
    addVcMsg("you", text);
    inp.value = "";
  }

  function addVcMsg(who, text) {
    const msgs = document.getElementById("vcMsgs");
    if (!msgs) return;
    const el = document.createElement("div");
    el.className = `vc-msg ${who}`;
    el.textContent = text;
    msgs.appendChild(el);
    msgs.scrollTop = msgs.scrollHeight;
  }

  /* ─── Controls ───────────────────────────────────────────────── */
  function toggleMic() {
    if (!localStream) return;
    micOn = !micOn;
    localStream.getAudioTracks().forEach(t => { t.enabled = micOn; });
    ["vcMic","vcMicMob"].forEach(id => document.getElementById(id)?.classList.toggle("muted", !micOn));
  }
  function toggleCam() {
    if (!localStream) return;
    camOn = !camOn;
    localStream.getVideoTracks().forEach(t => { t.enabled = camOn; });
    ["vcCam","vcCamMob"].forEach(id => document.getElementById(id)?.classList.toggle("muted", !camOn));
  }

  /* ─── Bind events ────────────────────────────────────────────── */
  function bindEvents() {
    // Incoming call buttons
    document.getElementById("vcAccept")?.addEventListener("click", async () => {
      document.getElementById("vcIncoming")?.classList.remove("show");
      isCaller = false;
      const ok = await getStream();
      if (!ok) return;
      socket.emit("videoCallResponse", { accepted: true });
      await openCallScreen();
    });
    document.getElementById("vcDecline")?.addEventListener("click", () => {
      document.getElementById("vcIncoming")?.classList.remove("show");
      callState = "idle";
      socket.emit("videoCallResponse", { accepted: false });
    });

    // Desktop controls
    document.getElementById("vcMic")?.addEventListener("click", toggleMic);
    document.getElementById("vcCam")?.addEventListener("click", toggleCam);
    document.getElementById("vcEnd")?.addEventListener("click", () => endCall(true));
    // Mobile controls
    document.getElementById("vcMicMob")?.addEventListener("click", toggleMic);
    document.getElementById("vcCamMob")?.addEventListener("click", toggleCam);
    document.getElementById("vcEndMob")?.addEventListener("click", () => endCall(true));

    // Chat
    document.getElementById("vcSend")?.addEventListener("click", vcSend);
    document.getElementById("vcInput")?.addEventListener("keydown", e => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); vcSend(); }
    });

    // Emoji toggles
    document.getElementById("vcEmojiBtn")?.addEventListener("click", e => {
      e.stopPropagation();
      document.getElementById("vcEmojiPanel")?.classList.toggle("open");
      document.getElementById("vcEmojiMobPanel")?.classList.remove("open");
      if (document.getElementById("vcEmojiPanel")?.classList.contains("open")) rebuildPanels();
    });
    document.getElementById("vcEmojiMobBtn")?.addEventListener("click", e => {
      e.stopPropagation();
      document.getElementById("vcEmojiMobPanel")?.classList.toggle("open");
      document.getElementById("vcEmojiPanel")?.classList.remove("open");
      if (document.getElementById("vcEmojiMobPanel")?.classList.contains("open")) rebuildPanels();
    });

    // Close panels on outside click
    document.addEventListener("click", closePanels);
    document.getElementById("vcEmojiPanel")?.addEventListener("click", e => e.stopPropagation());
    document.getElementById("vcEmojiMobPanel")?.addEventListener("click", e => e.stopPropagation());
  }

  /* ─── Socket events ──────────────────────────────────────────── */
  function bindSocket() {
    socket.on("videoCallRequest", () => {
      if (callState !== "idle") return;
      callState = "incoming";
      addRequestBubble("them");
      document.getElementById("vcIncoming")?.classList.add("show");
    });

    socket.on("videoCallResponse", async ({ accepted }) => {
      if (!accepted) {
        callState = "idle"; isCaller = false;
        document.getElementById("btnVideoCall")?.classList.remove("vc-live");
        setRequestStatus("declined");
        return;
      }
      setRequestStatus("accepted");
      await openCallScreen();
    });

    socket.on("videoCallEnd", () => {
      endCall(false);
      showToast?.("Call ended.", "");
    });

    // WebRTC relay
    socket.on("rtcOffer", async ({ offer }) => {
      buildPeer();
      await peerConn.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await peerConn.createAnswer();
      await peerConn.setLocalDescription(answer);
      socket.emit("rtcAnswer", { answer });
    });
    socket.on("rtcAnswer", async ({ answer }) => {
      await peerConn?.setRemoteDescription(new RTCSessionDescription(answer));
    });
    socket.on("rtcIceCandidate", async ({ candidate }) => {
      try { await peerConn?.addIceCandidate(new RTCIceCandidate(candidate)); } catch {}
    });

    // Emoji from partner
    socket.on("videoEmoji", ({ emoji }) => {
      if (callState === "active") displayEmoji(emoji);
    });

    // Mirror messages into vc chat panel
    socket.on("message", text => {
      if (callState === "active") addVcMsg("them", text);
    });

    // Typing
    socket.on("typing", isTyping => {
      const bar = document.getElementById("vcTyping");
      if (bar && callState === "active") bar.classList.toggle("show", !!isTyping);
    });

    // Partner left / new queue → end call
    socket.on("partnerLeft", () => endCall(false));

    // Enable/disable call button with connection state
    socket.on("matched", () => {
      requestStatusEl = null;
      const btn = document.getElementById("btnVideoCall");
      if (btn) btn.disabled = false;
    });
    socket.on("waiting", () => {
      const btn = document.getElementById("btnVideoCall");
      if (btn) btn.disabled = true;
      endCall(false);
    });
  }

  /* ─── Init ───────────────────────────────────────────────────── */
  function init() {
    injectCSS();
    injectHTML();
    bindEvents();
    bindSocket();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

})();