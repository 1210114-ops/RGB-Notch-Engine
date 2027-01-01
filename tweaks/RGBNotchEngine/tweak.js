// RGB Notch Engine 1.0.0 - Jinsb tweak: glowing border around the notch.
// APIs per official template: cls/views/hook/after/every/pref/onPrefs/onSwitch/device/log.
(function () {
  "use strict";
  const TAG = "[RGBNotch]";
  const dbg = (...a) => { try { if (pref("debug")) log(TAG, ...a); } catch (e) {} };
  // Duplicate-inject guard: a marker view class name lookup is unreliable, use a global flag if present.
  try { if (globalThis.__rgbNotchEngine) { log(TAG, "already running, skip"); return; } globalThis.__rgbNotchEngine = true; } catch (e) {}

  const UIView = cls("UIView"), UIWindow = cls("UIWindow"), UIColor = cls("UIColor"),
        UIScreen = cls("UIScreen"), UIApplication = cls("UIApplication"),
        UIViewController = cls("UIViewController"), CAGradientLayer = cls("CAGradientLayer");
  if (!UIView || !UIWindow || !UIColor || !UIScreen || !UIApplication || !UIViewController) {
    log(TAG, "required class missing, exit safely"); return;
  }

  const num = (k, d) => { const n = Number(pref(k)); return Number.isFinite(n) ? n : d; };
  const bool = (k, d) => { const v = pref(k); return v == null ? d : !!v; };
  function parseHex(s, fallback) {
    const m = /^#?([0-9a-fA-F]{6})$/.exec(String(s || "").trim());
    if (!m) return fallback;
    const n = parseInt(m[1], 16);
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
  }
  function hsl(h, s, l) { // h 0..1
    h = ((h % 1) + 1) % 1;
    const f = n => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [f(0), f(8), f(4)];
  }
  const uiColor = (rgb, a) => UIColor.colorWithRed_green_blue_alpha_(rgb[0], rgb[1], rgb[2], a);

  function scene() {
    let best = null, most = -1;
    try {
      for (const s of UIApplication.sharedApplication().connectedScenes().allObjects()) {
        if (!s.isKindOfClass_(cls("UIWindowScene"))) continue;
        const n = (s.activationState() === 0 ? 1 : 0) + (s.session().role() === "UIWindowSceneSessionRoleApplication" ? 2 : 0);
        if (n > most) { most = n; best = s; }
      }
    } catch (e) { dbg("scene error", String(e)); }
    return best;
  }

  const screen = UIScreen.mainScreen().bounds(); // [x,y,w,h] points
  const SW = (device && device.width) || screen[2], SH = (device && device.height) || screen[3];
  // iPhone 12 series sensor housing: 211x32pt, screen 428x926pt (12 Pro Max), safe-area top 47pt.
  // The notch touches the top edge: no pixels above it, so the border is a U around sides+bottom.
  function notchFrame() {
    const pad = num("thickness", 3) / 2 + 2;
    const w = 211 + num("widthAdjust", 0) + pad * 2, h = 32 + num("heightAdjust", 0) + pad * 2;
    const x = (SW - w) / 2 + num("offsetX", 0), y = num("offsetY", 0) - pad;
    return [x, y, w, h];
  }

  const clear = UIColor.clearColor();
  const first = scene();
  const emptyWin = UIWindow.alloc();
  const window = first ? emptyWin.initWithWindowScene_(first) : emptyWin.initWithFrame_(screen);
  const page = UIViewController.alloc().init();
  window.setFrame_(screen);
  window.setWindowLevel_(100000000);
  window.setBackgroundColor_(clear);
  window.setUserInteractionEnabled_(false);
  page.view().setBackgroundColor_(clear);
  page.view().setUserInteractionEnabled_(false);
  window.setRootViewController_(page);

  const border = UIView.alloc().init();
  border.setBackgroundColor_(clear);
  border.setUserInteractionEnabled_(false);
  page.view().addSubview_(border);
  const layer = border.layer();
  let gradient = null;
  if (CAGradientLayer) {
    gradient = CAGradientLayer.layer();
    try { layer.addSublayer_(gradient); } catch (e) { gradient = null; }
  }

  let stopTimer = null, t0 = Date.now(), running = false;

  function layout() {
    const f = notchFrame();
    border.setFrame_(f);
    const corner = num("corner", 18);
    try {
      layer.setCornerRadius_(corner);
      try { layer.setMaskedCorners_(4 | 8); } catch (e) {} // bottom corners only (U shape)
      layer.setBorderWidth_(num("thickness", 3));
      layer.setMasksToBounds_(false);
      layer.setShadowRadius_(num("glow", 12));
      layer.setShadowOpacity_(0.9);
      layer.setShadowOffset_([0, 0]);
      if (gradient) {
        gradient.setFrame_([0, 0, f[2], f[3]]);
        gradient.setCornerRadius_(corner);
        gradient.setMasksToBounds_(true);
        gradient.setOpacity_(0.0); // border color carries the effect; gradient kept for flow tint
      }
    } catch (e) { dbg("layout layer error", String(e)); }
  }

  function colorsAt(t) {
    const mode = String(pref("mode") || "Rainbow");
    const speed = num("speed", 50) / 50; // 1 = default
    const dir = bool("reverse", false) ? -1 : 1;
    const primary = parseHex(pref("primary"), [1, 0.18, 0.47]);
    const secondary = parseHex(pref("secondary"), [0, 0.83, 1]);
    const phase = t * 0.08 * speed * dir;
    let rgb = primary, alphaScale = 1;
    switch (mode) {
      case "Static": rgb = primary; break;
      case "Rainbow": rgb = hsl(phase, 1, 0.55); break;
      case "Breathing":
        rgb = primary;
        alphaScale = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.2 * speed * dir));
        break;
      case "RainbowBreathing":
        rgb = hsl(phase, 1, 0.55);
        alphaScale = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.2 * speed * dir));
        break;
      case "ColorFlow": {
        const k = 0.5 + 0.5 * Math.sin(t * 1.6 * speed * dir);
        rgb = primary.map((v, i) => v + (secondary[i] - v) * k);
        break;
      }
      case "Pulse": {
        const p = (t * speed) % 1;
        alphaScale = p < 0.18 ? 1 : 0.25 + 0.75 * Math.exp(-(p - 0.18) * 6);
        rgb = primary;
        break;
      }
      case "DualColor": {
        const k = (Math.floor(t * speed) % 2 === 0) ? 0 : 1;
        rgb = k ? secondary : primary;
        break;
      }
      default: rgb = hsl(phase, 1, 0.55);
    }
    const bright = num("brightness", 100) / 100;
    rgb = rgb.map(v => Math.min(1, v * bright));
    const alpha = (num("opacity", 90) / 100) * alphaScale;
    return { rgb, alpha };
  }

  function tick() {
    if (!running) return;
    const t = (Date.now() - t0) / 1000;
    const { rgb, alpha } = colorsAt(t);
    try {
      const c = uiColor(rgb, alpha);
      layer.setBorderColor_(c.CGColor());
      layer.setShadowColor_(uiColor(rgb, 1).CGColor());
      border.setAlpha_(1);
    } catch (e) { dbg("tick error", String(e)); }
  }

  function start() {
    if (stopTimer) { stopTimer(); stopTimer = null; }
    const on = bool("enabled", true);
    window.setHidden_(!on);
    border.setUserInteractionEnabled_(!bool("touch", true));
    if (!on) { running = false; return; }
    layout(); running = true; t0 = Date.now(); tick();
    if (bool("reduceMotion", false)) { dbg("reduce motion: static frame"); return; }
    const interval = bool("lowPower", false) ? 0.25 : 0.05;
    stopTimer = every(interval, tick);
    dbg("started mode=", pref("mode"), "device=", device && device.model, SW + "x" + SH);
  }

  function cleanup() {
    running = false;
    if (stopTimer) { stopTimer(); stopTimer = null; }
    try { window.setHidden_(true); border.removeFromSuperview(); } catch (e) {}
    try { globalThis.__rgbNotchEngine = false; } catch (e) {}
    dbg("cleaned up");
  }

  // Keep window alive across lock/scene changes (pattern from official NetHUD example).
  every(2, () => {
    if (!bool("enabled", true)) return;
    try {
      const s = window.windowScene(), lost = !s || s.activationState() === -1;
      if (lost || window.isHidden()) {
        const other = lost ? scene() : null;
        if (other) window.setWindowScene_(other);
        window.setHidden_(false); layout();
      }
    } catch (e) { dbg("keepalive error", String(e)); }
  });

  onPrefs(start);
  onSwitch(on => { if (on) start(); else cleanup(); });
  start();
  log(TAG, "loaded on", device && device.model, "iOS", device && device.system);
})();
