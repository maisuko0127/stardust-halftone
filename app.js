(() => {
  "use strict";

  const TAU = Math.PI * 2;
  const DISPLAY_MAX = 1280;
  const DEFAULT_STAR_SEED = 20261209;

  const DEFAULTS = Object.freeze({
    density: 84,
    contrast: 48,
    shape: "round",
    glow: 64,
    bloom: 52,
    colorDark: "#062a5c",
    colorLight: "#cdfbff",
    starCount: 18,
    starSize: 100,
    preset: "abyss",
    exportSize: 1600,
  });

  const PRESETS = {
    abyss: { dark: "#062a5c", light: "#cdfbff" },
    violet: { dark: "#1b0b38", light: "#f4ddff" },
    jade: { dark: "#052a26", light: "#d6ffe9" },
    ember: { dark: "#250c16", light: "#ffe1cd" },
  };

  const canvas = document.getElementById("previewCanvas");
  const ctx = canvas.getContext("2d");

  const ui = {
    dropZone: document.getElementById("dropZone"),
    canvasHolder: document.getElementById("canvasHolder"),
    fileInput: document.getElementById("fileInput"),
    importBtn: document.getElementById("importBtn"),
    uploadTile: document.getElementById("uploadTile"),
    exportBtn: document.getElementById("exportBtn"),
    compareBtn: document.getElementById("compareBtn"),
    loading: document.getElementById("canvasLoading"),
    fileName: document.getElementById("fileName"),
    dragHint: document.getElementById("dragHint"),
    toast: document.getElementById("toast"),

    density: document.getElementById("densityRange"),
    densityValue: document.getElementById("densityValue"),
    densityNote: document.getElementById("densityNote"),
    contrast: document.getElementById("contrastRange"),
    contrastValue: document.getElementById("contrastValue"),
    shapeGroup: document.getElementById("shapeGroup"),

    glow: document.getElementById("glowRange"),
    glowValue: document.getElementById("glowValue"),
    bloom: document.getElementById("bloomRange"),
    bloomValue: document.getElementById("bloomValue"),
    darkColor: document.getElementById("darkColor"),
    darkColorText: document.getElementById("darkColorText"),
    darkColorDot: document.getElementById("darkColorDot"),
    lightColor: document.getElementById("lightColor"),
    lightColorText: document.getElementById("lightColorText"),
    lightColorDot: document.getElementById("lightColorDot"),

    starCount: document.getElementById("starCountRange"),
    starCountValue: document.getElementById("starCountValue"),
    starSize: document.getElementById("starSizeRange"),
    starSizeValue: document.getElementById("starSizeValue"),
    scatterBtn: document.getElementById("scatterBtn"),
    clearStarsBtn: document.getElementById("clearStarsBtn"),

    presetGrid: document.getElementById("presetGrid"),
    resetBtn: document.getElementById("resetBtn"),
    exportSizeGroup: document.getElementById("exportSizeGroup"),
  };

  const state = {
    image: null,
    imageName: "",
    displayW: 900,
    displayH: 900,
    artwork: null,
    stars: [],
    starSeed: DEFAULT_STAR_SEED,
    selectedStar: -1,
    drag: null,
    comparing: false,
    exporting: false,
    processQueued: false,
    rafId: 0,
    grainCanvas: null,
    toastTimer: 0,
    hasDraggedStar: false,
    settings: { ...DEFAULTS },
  };

  /* ------------------------------ utilities ------------------------------ */

  const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));

  function hexToRgb(hex) {
    let h = String(hex || "#000000").replace("#", "").trim();
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    if (h.length !== 6) h = "000000";
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }

  function rgbToHex(rgb) {
    return (
      "#" +
      rgb
        .map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()
    );
  }

  function rgbStr(rgb) {
    return `rgb(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])})`;
  }

  function rgba(rgb, alpha) {
    return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${alpha})`;
  }

  function mixRgb(a, b, t) {
    const amt = clamp(t);
    return [
      a[0] + (b[0] - a[0]) * amt,
      a[1] + (b[1] - a[1]) * amt,
      a[2] + (b[2] - a[2]) * amt,
    ];
  }

  function rgbToHsl(rgb) {
    const r = rgb[0] / 255;
    const g = rgb[1] / 255;
    const b = rgb[2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h = 0;
    let s = 0;
    const l = (max + min) / 2;

    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r:
          h = (g - b) / d + (g < b ? 6 : 0);
          break;
        case g:
          h = (b - r) / d + 2;
          break;
        default:
          h = (r - g) / d + 4;
      }
      h /= 6;
    }
    return [h * 360, s, l];
  }

  function hueToRgb(p, q, t) {
    let v = t;
    if (v < 0) v += 1;
    if (v > 1) v -= 1;
    if (v < 1 / 6) return p + (q - p) * 6 * v;
    if (v < 1 / 2) return q;
    if (v < 2 / 3) return p + (q - p) * (2 / 3 - v) * 6;
    return p;
  }

  function hslToRgb(h, s, l) {
    const hue = ((h % 360) + 360) % 360 / 360;
    if (s === 0) {
      const v = l * 255;
      return [v, v, v];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [
      hueToRgb(p, q, hue + 1 / 3) * 255,
      hueToRgb(p, q, hue) * 255,
      hueToRgb(p, q, hue - 1 / 3) * 255,
    ];
  }

  function makePalette(settings) {
    const dark = hexToRgb(settings.colorDark);
    const light = hexToRgb(settings.colorLight);
    const darkHsl = rgbToHsl(dark);
    const lightHsl = rgbToHsl(light);
    let hueDelta = ((lightHsl[0] - darkHsl[0] + 540) % 360) - 180;
    const midHue = (darkHsl[0] + hueDelta * 0.6 + 360) % 360;
    const midSat = clamp(Math.max(darkHsl[1] * 0.95, lightHsl[1] * 0.9, 0.7), 0.35, 1);
    const mid = hslToRgb(midHue, midSat, 0.53);
    const background = mixRgb(dark, [0, 2, 8], 0.55);

    return {
      dark,
      light,
      mid,
      background,
      deep: mixRgb(background, [0, 0, 0], 0.3),
    };
  }

  function buildColorLut(palette) {
    const lut = new Array(256);
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      let color;
      if (t < 0.58) {
        color = mixRgb(palette.dark, palette.mid, Math.pow(t / 0.58, 1.25));
      } else {
        color = mixRgb(palette.mid, palette.light, Math.pow((t - 0.58) / 0.42, 1.2));
      }
      lut[i] = rgbStr(color);
    }
    return lut;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function random() {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function toast(message, isError = false) {
    ui.toast.textContent = message;
    ui.toast.classList.toggle("is-error", isError);
    ui.toast.classList.add("is-visible");
    clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => {
      ui.toast.classList.remove("is-visible");
    }, 2600);
  }

  function setRangeFill(input) {
    const min = Number(input.min) || 0;
    const max = Number(input.max) || 100;
    const value = Number(input.value);
    const p = ((value - min) / (max - min)) * 100;
    input.style.setProperty("--p", `${clamp(p, 0, 100)}%`);
  }

  function output(input, value) {
    input.value = value;
    setRangeFill(input);
  }

  /* ------------------------------ grain ------------------------------ */

  function getGrainPattern(targetCtx) {
    if (!state.grainCanvas) {
      const grain = document.createElement("canvas");
      grain.width = 150;
      grain.height = 150;
      const gc = grain.getContext("2d");
      const data = gc.createImageData(grain.width, grain.height);
      for (let i = 0; i < data.data.length; i += 4) {
        const v = 108 + Math.random() * 70;
        data.data[i] = v;
        data.data[i + 1] = v;
        data.data[i + 2] = v;
        data.data[i + 3] = 255;
      }
      gc.putImageData(data, 0, 0);
      state.grainCanvas = grain;
    }
    return targetCtx.createPattern(state.grainCanvas, "repeat");
  }

  /* ------------------------------ artwork ------------------------------ */

  function paintBackground(c, W, H, palette) {
    const base = palette.background;
    c.fillStyle = rgbStr(base);
    c.fillRect(0, 0, W, H);

    const longSide = Math.max(W, H);
    let glow = c.createRadialGradient(
      W * 0.74,
      H * 0.14,
      0,
      W * 0.74,
      H * 0.14,
      longSide * 0.8
    );
    glow.addColorStop(0, rgba(palette.mid, 0.3));
    glow.addColorStop(0.34, rgba(palette.mid, 0.09));
    glow.addColorStop(1, rgba(palette.dark, 0));
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);

    glow = c.createRadialGradient(
      W * 0.14,
      H * 0.94,
      0,
      W * 0.14,
      H * 0.94,
      longSide * 0.56
    );
    glow.addColorStop(0, rgba(palette.dark, 0.55));
    glow.addColorStop(0.5, rgba(palette.mid, 0.045));
    glow.addColorStop(1, rgba(palette.dark, 0));
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);

    const wash = c.createLinearGradient(0, 0, W, H);
    wash.addColorStop(0, "rgba(0, 1, 5, 0.24)");
    wash.addColorStop(0.48, "rgba(0, 0, 0, 0)");
    wash.addColorStop(1, "rgba(0, 1, 6, 0.34)");
    c.fillStyle = wash;
    c.fillRect(0, 0, W, H);
  }

  function averageLuma(gray, W, H, x0, y0, size) {
    const samples = clamp(Math.round(size / 2.4), 2, 5);
    const step = size / samples;
    let sum = 0;
    let count = 0;
    for (let sy = 0; sy < samples; sy++) {
      let py = Math.floor(y0 + (sy + 0.5) * step);
      py = clamp(py, 0, H - 1);
      for (let sx = 0; sx < samples; sx++) {
        let px = Math.floor(x0 + (sx + 0.5) * step);
        px = clamp(px, 0, W - 1);
        sum += gray[py * W + px];
        count++;
      }
    }
    return sum / (count * 255);
  }

  function histogramPercentile(histogram, total, percentile) {
    const target = total * clamp(percentile);
    let running = 0;
    for (let i = 0; i < histogram.length; i++) {
      running += histogram[i];
      if (running >= target) return i / 255;
    }
    return 1;
  }

  function renderArtwork(W, H) {
    if (!state.image) return null;

    const settings = state.settings;
    const palette = makePalette(settings);
    const lut = buildColorLut(palette);

    const art = document.createElement("canvas");
    art.width = W;
    art.height = H;
    const c = art.getContext("2d");
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";

    paintBackground(c, W, H, palette);

    const source = document.createElement("canvas");
    source.width = W;
    source.height = H;
    const sourceCtx = source.getContext("2d", { willReadFrequently: true });
    sourceCtx.imageSmoothingEnabled = true;
    sourceCtx.imageSmoothingQuality = "high";
    sourceCtx.drawImage(state.image, 0, 0, W, H);

    let pixels;
    try {
      pixels = sourceCtx.getImageData(0, 0, W, H).data;
    } catch (error) {
      throw new Error("浏览器阻止了像素读取，请通过本地服务器打开页面。");
    }

    const gray = new Uint8Array(W * H);
    const histogram = new Uint32Array(256);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      const l = (pixels[p] * 0.2126 + pixels[p + 1] * 0.7152 + pixels[p + 2] * 0.0722) / 255;
      const raw = clamp(l);
      gray[i] = raw * 255;
      histogram[Math.round(raw * 255)]++;
    }

    // Make the halftone respond to the picture in front of it. A lot of
    // illustration work is high-key (this sample's median is around 0.75),
    // so a fixed curve blows the whole frame out. Auto-levels plus a gentle
    // exposure target keeps the shadows deep and the mid-tones blue.
    const totalPixels = W * H;
    let low = histogramPercentile(histogram, totalPixels, 0.02);
    let high = histogramPercentile(histogram, totalPixels, 0.985);
    if (high - low < 0.08) {
      low = 0;
      high = 1;
    }
    const median = histogramPercentile(histogram, totalPixels, 0.5);
    const medianStretched = clamp((median - low) / (high - low), 0.06, 0.97);
    const targetMedian = 0.37;
    const autoGamma = clamp(Math.log(targetMedian) / Math.log(medianStretched), 0.78, 2.55);
    const contrast = 0.92 + (settings.contrast / 100) * 0.64;

    for (let i = 0; i < gray.length; i++) {
      let l = (gray[i] / 255 - low) / (high - low);
      l = Math.pow(clamp(l), autoGamma);
      l = (l - 0.5) * contrast + 0.5;
      l = clamp(l);
      gray[i] = (l * l * (3 - 2 * l)) * 255;
    }

    const density = settings.density / 100;
    const longSide = Math.max(W, H);
    const cell = Math.max(3.1, (4.25 + (1 - density) * 10.75) * (longSide / 1100));
    const cols = Math.ceil(W / cell);
    const rows = Math.ceil(H / cell);

    // A dusting of faint halftone nodes keeps the deep shadows from feeling empty.
    c.save();
    c.fillStyle = rgba(palette.mid, 0.09);
    c.beginPath();
    const dustRadius = Math.max(0.38, cell * 0.045);
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const cx = Math.min(W, gx * cell + cell * 0.5);
        const cy = Math.min(H, gy * cell + cell * 0.5);
        c.moveTo(cx + dustRadius, cy);
        c.arc(cx, cy, dustRadius, 0, TAU);
      }
    }
    c.fill();
    c.restore();

    const BIN_COUNT = 96;
    const bins = Array.from({ length: BIN_COUNT }, () => []);

    for (let gy = 0; gy < rows; gy++) {
      const y0 = gy * cell;
      const cy = Math.min(H, y0 + cell * 0.5);
      for (let gx = 0; gx < cols; gx++) {
        const x0 = gx * cell;
        const cx = Math.min(W, x0 + cell * 0.5);

        const average = averageLuma(gray, W, H, x0, y0, cell);
        const px = clamp(Math.floor(cx), 0, W - 1);
        const py = clamp(Math.floor(cy), 0, H - 1);
        const center = gray[py * W + px] / 255;
        let value = clamp(average * 0.6 + center * 0.4);

        // A gentle S-curve gives the dots crisp, print-like edges.
        value = value * value * (3 - 2 * value);
        const radius = Math.max(cell * 0.045, Math.pow(value, 0.82) * cell * 0.555);
        const bin = clamp(Math.round(value * (BIN_COUNT - 1)), 0, BIN_COUNT - 1);
        bins[bin].push(cx, cy, radius);
      }
    }

    c.save();
    c.globalAlpha = 0.985;
    for (let b = 0; b < BIN_COUNT; b++) {
      const points = bins[b];
      if (!points.length) continue;
      c.fillStyle = lut[Math.round((b / (BIN_COUNT - 1)) * 255)];
      c.beginPath();

      if (settings.shape === "round") {
        for (let i = 0; i < points.length; i += 3) {
          const x = points[i];
          const y = points[i + 1];
          const r = points[i + 2];
          c.moveTo(x + r, y);
          c.arc(x, y, r, 0, TAU);
        }
      } else if (settings.shape === "square") {
        for (let i = 0; i < points.length; i += 3) {
          const x = points[i];
          const y = points[i + 1];
          const r = points[i + 2] * 1.08;
          c.rect(x - r, y - r, r * 2, r * 2);
        }
      } else {
        for (let i = 0; i < points.length; i += 3) {
          const x = points[i];
          const y = points[i + 1];
          const r = points[i + 2] * 1.25;
          c.moveTo(x, y - r);
          c.lineTo(x + r, y);
          c.lineTo(x, y + r);
          c.lineTo(x - r, y);
          c.closePath();
        }
      }
      c.fill();
    }
    c.restore();

    applyBloom(art, c, W, H, settings, palette);

    // Vignette.
    const vg = c.createRadialGradient(
      W * 0.5,
      H * 0.47,
      Math.min(W, H) * 0.24,
      W * 0.5,
      H * 0.5,
      Math.max(W, H) * 0.79
    );
    vg.addColorStop(0, "rgba(0, 2, 7, 0)");
    vg.addColorStop(0.64, "rgba(0, 2, 7, 0.03)");
    vg.addColorStop(1, "rgba(0, 2, 7, 0.48)");
    c.fillStyle = vg;
    c.fillRect(0, 0, W, H);

    // Fine print grain.
    c.save();
    c.globalCompositeOperation = "soft-light";
    c.globalAlpha = 0.055;
    c.fillStyle = getGrainPattern(c);
    c.fillRect(0, 0, W, H);
    c.restore();

    return art;
  }

  function applyBloom(art, c, W, H, settings, palette) {
    const strength = settings.glow / 100;
    if (strength <= 0.005) return;

    const longSide = Math.max(W, H);
    const bloomRadius = (2.4 + (settings.bloom / 100) * 12.5) * (longSide / 1100);
    const layers = [
      { scale: 0.56, blur: bloomRadius * 0.34, alpha: 0.29 * strength },
      { scale: 0.28, blur: bloomRadius * 1.02, alpha: 0.25 * strength },
    ];

    const buffer = document.createElement("canvas");
    const bctx = buffer.getContext("2d");

    c.save();
    c.globalCompositeOperation = "screen";
    for (const layer of layers) {
      const bw = Math.max(1, Math.round(W * layer.scale));
      const bh = Math.max(1, Math.round(H * layer.scale));
      buffer.width = bw;
      buffer.height = bh;
      bctx.clearRect(0, 0, bw, bh);
      bctx.filter = `blur(${Math.max(0.5, layer.blur * layer.scale)}px) brightness(1.24) saturate(1.16) contrast(1.5)`;
      bctx.drawImage(art, 0, 0, bw, bh);
      bctx.filter = "none";
      c.globalAlpha = layer.alpha;
      c.drawImage(buffer, 0, 0, W, H);
    }
    c.restore();

    // A very soft colored veil, only visible in the brighter half of the image.
    c.save();
    c.globalCompositeOperation = "screen";
    c.globalAlpha = 0.07 * strength;
    const wash = c.createRadialGradient(
      W * 0.68,
      H * 0.22,
      0,
      W * 0.68,
      H * 0.22,
      longSide * 0.62
    );
    wash.addColorStop(0, rgba(palette.light, 0.55));
    wash.addColorStop(0.45, rgba(palette.mid, 0.12));
    wash.addColorStop(1, rgba(palette.mid, 0));
    c.fillStyle = wash;
    c.fillRect(0, 0, W, H);
    c.restore();
  }

  /* ------------------------------ stars ------------------------------ */

  function createStar(index, seed) {
    const rng = mulberry32((seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0);
    const angle = rng() * TAU;
    const ring = 0.29 + rng() * 0.24;

    let x = 0.5 + Math.cos(angle) * ring * (0.96 + rng() * 0.08);
    let y = 0.5 + Math.sin(angle) * ring * (0.86 + rng() * 0.12);

    // A handful of tiny stars drift closer to the centre.
    if (rng() < 0.12) {
      x = 0.2 + rng() * 0.6;
      y = 0.2 + rng() * 0.6;
    }

    x = clamp(x, 0.035, 0.965);
    y = clamp(y, 0.045, 0.955);

    const big = rng();
    const size = 0.013 + Math.pow(big, 1.9) * 0.066;
    const styleRoll = rng();
    const style = styleRoll > 0.8 ? "flare" : "solid";

    return {
      x,
      y,
      size,
      style,
      rotation: rng() * Math.PI,
      alpha: 0.82 + rng() * 0.18,
      companion: rng() < 0.42
        ? {
            dx: (rng() - 0.5) * 0.06,
            dy: (rng() - 0.28) * 0.06,
            size: 0.006 + rng() * 0.009,
          }
        : null,
    };
  }

  function syncStarArray(count) {
    if (count > state.stars.length) {
      for (let i = state.stars.length; i < count; i++) {
        state.stars.push(createStar(i, state.starSeed));
      }
    } else if (count < state.stars.length) {
      state.stars.length = count;
    }
    if (state.selectedStar >= state.stars.length) state.selectedStar = -1;
  }

  function starPath(c, R, innerRatio = 0.17, points = 4) {
    c.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const radius = i % 2 === 0 ? R : R * innerRatio;
      const angle = -Math.PI / 2 + (i * Math.PI) / points;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
  }

  function drawStar(c, star, x, y, R, palette, strength) {
    if (R < 0.8) return;
    c.save();
    c.translate(x, y);
    c.rotate(star.rotation);

    c.globalAlpha = 1;
    c.shadowColor = rgba(palette.mid, 0.9);
    c.shadowBlur = R * (1.2 + strength * 2.4);
    c.lineJoin = "round";

    if (star.style === "outline") {
      c.fillStyle = rgba(palette.light, 0.08);
      starPath(c, R, 0.22);
      c.fill();
      c.strokeStyle = rgba(palette.light, 0.98);
      c.lineWidth = Math.max(1.2, R * 0.075);
      c.stroke();
      c.globalAlpha = 1;
      c.fillStyle = "#ffffff";
      c.beginPath();
      c.arc(0, 0, Math.max(0.8, R * 0.08), 0, TAU);
      c.fill();
    } else {
      const gradient = c.createLinearGradient(-R, -R, R * 0.9, R);
      gradient.addColorStop(0, "#ffffff");
      gradient.addColorStop(0.5, "#ffffff");
      gradient.addColorStop(0.84, rgba(palette.light, 1));
      gradient.addColorStop(1, rgba(palette.light, 1));
      c.fillStyle = gradient;
      starPath(c, R, star.style === "flare" ? 0.15 : 0.22);
      c.fill();

      c.shadowBlur = R * (0.7 + strength * 1.2);
      c.globalAlpha = 1;
      c.fillStyle = "#ffffff";
      c.beginPath();
      c.arc(0, 0, Math.max(0.7, R * 0.06), 0, TAU);
      c.fill();
    }

    if (star.style === "flare") {
      c.globalAlpha = star.alpha * 0.56;
      c.strokeStyle = rgba(palette.light, 0.8);
      c.lineWidth = Math.max(0.55, R * 0.012);
      c.beginPath();
      c.moveTo(-R * 1.65, 0);
      c.lineTo(-R * 0.9, 0);
      c.moveTo(R * 0.9, 0);
      c.lineTo(R * 1.65, 0);
      c.moveTo(0, -R * 1.55);
      c.lineTo(0, -R * 0.9);
      c.stroke();
    }

    if (star.companion) {
      const cr = Math.max(1.4, star.companion.size * Math.min(WIDTH_HINT, HEIGHT_HINT));
      c.translate(star.companion.dx * WIDTH_HINT, star.companion.dy * HEIGHT_HINT);
      c.globalAlpha = 0.95;
      c.fillStyle = "#ffffff";
      c.shadowBlur = cr * 5;
      starPath(c, cr * 1.9, 0.18);
      c.fill();
    }

    c.restore();
  }

  let WIDTH_HINT = 900;
  let HEIGHT_HINT = 900;

  function drawStars(c, W, H, forExport = false) {
    WIDTH_HINT = W;
    HEIGHT_HINT = H;
    if (!state.stars.length) return;

    const palette = makePalette(state.settings);
    const sizeScale = Math.min(W, H) * (state.settings.starSize / 100);
    const strength = state.settings.glow / 100;

    for (const star of state.stars) {
      const x = star.x * W;
      const y = star.y * H;
      drawStar(c, star, x, y, star.size * sizeScale, palette, strength);
    }

    if (!forExport && state.selectedStar >= 0 && state.selectedStar < state.stars.length) {
      const star = state.stars[state.selectedStar];
      const R = star.size * sizeScale;
      c.save();
      c.translate(star.x * W, star.y * H);
      c.rotate(star.rotation);
      c.globalAlpha = 0.9;
      c.setLineDash([3, 4]);
      c.lineWidth = 1;
      c.strokeStyle = "rgba(242, 239, 210, 0.82)";
      c.beginPath();
      c.arc(0, 0, R * 1.8 + 7, 0, TAU);
      c.stroke();
      c.setLineDash([]);
      c.strokeStyle = "rgba(103, 242, 255, 0.9)";
      c.beginPath();
      c.arc(0, 0, R * 1.8 + 9, -0.4, 0.2);
      c.stroke();
      c.restore();
    }
  }

  /* ------------------------------ rendering ------------------------------ */

  function processScene() {
    if (!state.image) return;
    state.artwork = renderArtwork(state.displayW, state.displayH);
    renderFinal();
  }

  function scheduleProcess() {
    if (state.processQueued) return;
    state.processQueued = true;
    state.rafId = requestAnimationFrame(() => {
      state.processQueued = false;
      state.rafId = 0;
      try {
        processScene();
      } catch (error) {
        console.error(error);
        toast(error.message || "处理图片时出了点问题", true);
      }
    });
  }

  function renderFinal() {
    if (!state.image) return;

    if (state.comparing) {
      drawOriginal();
      return;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (state.artwork) {
      ctx.drawImage(state.artwork, 0, 0, canvas.width, canvas.height);
    }
    drawStars(ctx, canvas.width, canvas.height, false);
  }

  function drawOriginal() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!state.image) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(state.image, 0, 0, canvas.width, canvas.height);
  }

  function setComparison(active) {
    if (!state.image) return;
    state.comparing = active;
    ui.compareBtn.classList.toggle("is-active", active);
    document.body.classList.toggle("comparing", active);
    if (active) {
      drawOriginal();
    } else {
      renderFinal();
    }
  }

  /* ------------------------------ image loading ------------------------------ */

  function loadImage(src, name, announce = false) {
    if (!src) return;
    ui.loading.hidden = false;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      try {
        const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
        const scale = Math.min(1, DISPLAY_MAX / maxSide);
        state.image = img;
        state.imageName = name || "untitled";
        state.displayW = Math.max(1, Math.round(img.naturalWidth * scale));
        state.displayH = Math.max(1, Math.round(img.naturalHeight * scale));
        state.selectedStar = -1;
        state.stars = [];
        state.starSeed = DEFAULT_STAR_SEED;
        syncStarArray(state.settings.starCount);

        canvas.width = state.displayW;
        canvas.height = state.displayH;
        ui.fileName.textContent = state.imageName;
        ui.fileName.title = `${name} · ${img.naturalWidth} × ${img.naturalHeight}px`;
        document.title = `${state.imageName} — 星屑 HALFTONE`;

        // Let the loading veil paint before the synchronous halftone pass.
        window.setTimeout(() => {
          try {
            processScene();
            if (announce) toast(`已显影：${state.imageName}`);
          } catch (error) {
            console.error(error);
            drawOriginal();
            toast(error.message || "图片处理失败", true);
          } finally {
            ui.loading.hidden = true;
          }
        }, 40);
      } catch (error) {
        console.error(error);
        ui.loading.hidden = true;
        toast("图片加载失败，请换一张试试", true);
      }
    };
    img.onerror = () => {
      ui.loading.hidden = true;
      toast("无法读取这张图片，请确认文件格式", true);
    };
    img.src = src;
  }

  function readFile(file) {
    if (!file) return;
    if (!file.type || !file.type.startsWith("image/")) {
      toast("请选择 JPG、PNG 或 WEBP 图片", true);
      return;
    }
    if (file.size > 35 * 1024 * 1024) {
      toast("图片超过 35MB，换一张小一点的吧", true);
      return;
    }
    const url = URL.createObjectURL(file);
    const name = file.name || "stardust.jpg";
    const preload = new Image();
    preload.onload = () => {
      loadImage(url, name, true);
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    };
    preload.onerror = () => {
      URL.revokeObjectURL(url);
      toast("无法读取这张图片，请确认文件格式", true);
    };
    preload.src = url;
  }

  /* ------------------------------ controls ------------------------------ */

  function updateStarsFromRange() {
    const count = Number(ui.starCount.value);
    state.settings.starCount = count;
    ui.starCountValue.textContent = String(count);
    setRangeFill(ui.starCount);
    syncStarArray(count);
    state.selectedStar = -1;
    renderFinal();
  }

  function updateDensityNote() {
    const density = Number(ui.density.value);
    ui.densityNote.textContent = density < 30 ? "COARSE" : density < 72 ? "FINE" : "ULTRA";
  }

  function syncControls() {
    const s = state.settings;

    output(ui.density, s.density);
    ui.densityValue.textContent = String(s.density);
    updateDensityNote();

    output(ui.contrast, s.contrast);
    ui.contrastValue.textContent = String(s.contrast);

    output(ui.glow, s.glow);
    ui.glowValue.textContent = String(s.glow);
    output(ui.bloom, s.bloom);
    ui.bloomValue.textContent = String(s.bloom);

    output(ui.starCount, s.starCount);
    ui.starCountValue.textContent = String(s.starCount);
    output(ui.starSize, s.starSize);
    ui.starSizeValue.textContent = `${s.starSize}%`;

    ui.darkColor.value = s.colorDark;
    ui.darkColorText.textContent = s.colorDark.toUpperCase();
    ui.darkColorDot.style.setProperty("--c", s.colorDark);
    ui.lightColor.value = s.colorLight;
    ui.lightColorText.textContent = s.colorLight.toUpperCase();
    ui.lightColorDot.style.setProperty("--c", s.colorLight);

    ui.shapeGroup.querySelectorAll(".shape-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.shape === s.shape);
    });

    ui.presetGrid.querySelectorAll(".preset").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.preset === s.preset);
    });

    ui.exportSizeGroup.querySelectorAll("button").forEach((btn) => {
      btn.classList.toggle("is-active", Number(btn.dataset.size) === s.exportSize);
    });
  }

  function applyPreset(presetKey) {
    const preset = PRESETS[presetKey];
    if (!preset) return;
    state.settings.preset = presetKey;
    state.settings.colorDark = preset.dark;
    state.settings.colorLight = preset.light;
    syncControls();
    scheduleProcess();
  }

  function setCustomColor(kind, value) {
    if (kind === "dark") state.settings.colorDark = value.toLowerCase();
    else state.settings.colorLight = value.toLowerCase();
    state.settings.preset = "";
    ui.presetGrid.querySelectorAll(".preset").forEach((btn) => btn.classList.remove("is-active"));
    syncControls();
    scheduleProcess();
  }

  function resetAll() {
    state.settings = { ...DEFAULTS };
    state.starSeed = DEFAULT_STAR_SEED;
    state.selectedStar = -1;
    state.stars = [];
    syncStarArray(state.settings.starCount);
    syncControls();
    scheduleProcess();
    toast("参数已回到初始值");
  }

  function scatterStars() {
    state.starSeed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    state.stars = [];
    syncStarArray(state.settings.starCount);
    state.selectedStar = -1;
    renderFinal();
    toast("星屑重新散落");
  }

  function clearStars() {
    state.settings.starCount = 0;
    state.stars = [];
    state.selectedStar = -1;
    syncControls();
    renderFinal();
    toast("星屑已收起");
  }

  /* ------------------------------ pointer interactions ------------------------------ */

  function getCanvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: clamp((event.clientX - rect.left) / rect.width, 0, 1),
      y: clamp((event.clientY - rect.top) / rect.height, 0, 1),
      px: ((event.clientX - rect.left) / rect.width) * canvas.width,
      py: ((event.clientY - rect.top) / rect.height) * canvas.height,
      cssScale: canvas.width / Math.max(1, rect.width),
    };
  }

  function findStarAt(point) {
    const W = canvas.width;
    const H = canvas.height;
    const sizeScale = Math.min(W, H) * (state.settings.starSize / 100);
    for (let i = state.stars.length - 1; i >= 0; i--) {
      const star = state.stars[i];
      const dx = star.x * W - point.px;
      const dy = star.y * H - point.py;
      const R = star.size * sizeScale;
      const hit = Math.max(R * 1.5, 13 * point.cssScale);
      if (dx * dx + dy * dy <= hit * hit) return i;
    }
    return -1;
  }

  function hideDragHint() {
    if (!state.hasDraggedStar) {
      state.hasDraggedStar = true;
      ui.dragHint.classList.add("is-hidden");
    }
  }

  function onCanvasPointerDown(event) {
    if (!state.image || state.comparing || event.button !== 0) return;
    const point = getCanvasPoint(event);
    const index = findStarAt(point);
    if (index < 0) {
      state.selectedStar = -1;
      renderFinal();
      return;
    }

    event.preventDefault();
    const star = state.stars[index];
    state.selectedStar = index;
    state.drag = {
      index,
      pointerId: event.pointerId,
      offsetX: star.x - point.x,
      offsetY: star.y - point.y,
    };
    canvas.setPointerCapture?.(event.pointerId);
    canvas.classList.add("is-grabbing");
    canvas.classList.remove("can-grab");
    renderFinal();
  }

  function onCanvasPointerMove(event) {
    if (!state.image) return;

    if (state.drag) {
      const point = getCanvasPoint(event);
      const star = state.stars[state.drag.index];
      if (!star) return;
      star.x = clamp(point.x + state.drag.offsetX, 0.018, 0.982);
      star.y = clamp(point.y + state.drag.offsetY, 0.025, 0.975);
      hideDragHint();
      renderFinal();
      return;
    }

    if (state.comparing) return;
    const point = getCanvasPoint(event);
    const index = findStarAt(point);
    canvas.classList.toggle("can-grab", index >= 0);
  }

  function onCanvasPointerUp(event) {
    if (!state.drag) return;
    const drag = state.drag;
    state.drag = null;
    canvas.classList.remove("is-grabbing");
    if (canvas.hasPointerCapture?.(drag.pointerId)) {
      canvas.releasePointerCapture(drag.pointerId);
    }
    if (event) {
      const point = getCanvasPoint(event);
      canvas.classList.toggle("can-grab", findStarAt(point) >= 0);
    }
    renderFinal();
  }

  function onCanvasDoubleClick(event) {
    if (!state.image || state.comparing) return;
    const point = getCanvasPoint(event);
    const index = findStarAt(point);
    if (index < 0) return;
    const fresh = createStar(index + 997, (Date.now() ^ state.starSeed) >>> 0);
    const star = state.stars[index];
    star.x = fresh.x;
    star.y = fresh.y;
    star.rotation = fresh.rotation;
    state.selectedStar = index;
    renderFinal();
  }

  function onCanvasPointerLeave() {
    if (!state.drag) canvas.classList.remove("can-grab");
  }

  /* ------------------------------ file interactions ------------------------------ */

  function openFilePicker() {
    ui.fileInput.click();
  }

  function bindDropZone() {
    let dragDepth = 0;

    ui.dropZone.addEventListener("dragenter", (event) => {
      event.preventDefault();
      dragDepth++;
      ui.dropZone.classList.add("is-dragover");
    });

    ui.dropZone.addEventListener("dragover", (event) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      ui.dropZone.classList.add("is-dragover");
    });

    ui.dropZone.addEventListener("dragleave", (event) => {
      event.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) ui.dropZone.classList.remove("is-dragover");
    });

    ui.dropZone.addEventListener("drop", (event) => {
      event.preventDefault();
      dragDepth = 0;
      ui.dropZone.classList.remove("is-dragover");
      const file = event.dataTransfer?.files?.[0];
      if (file) readFile(file);
    });

    window.addEventListener("dragover", (event) => event.preventDefault());
    window.addEventListener("drop", (event) => {
      if (!ui.dropZone.contains(event.target)) event.preventDefault();
    });
  }

  /* ------------------------------ export ------------------------------ */

  async function exportPng() {
    if (!state.image || state.exporting) return;
    state.exporting = true;
    const label = ui.exportBtn.querySelector("span");
    const previousLabel = label.textContent;
    label.textContent = "渲染中…";
    ui.exportBtn.classList.add("is-busy");
    ui.exportBtn.setAttribute("aria-busy", "true");
    ui.loading.hidden = false;

    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 30)));

    try {
      const targetSide = state.settings.exportSize;
      const ratio = targetSide / Math.max(state.displayW, state.displayH);
      const W = Math.max(1, Math.round(state.displayW * ratio));
      const H = Math.max(1, Math.round(state.displayH * ratio));

      const art = renderArtwork(W, H);
      const out = document.createElement("canvas");
      out.width = W;
      out.height = H;
      const outCtx = out.getContext("2d");
      outCtx.imageSmoothingEnabled = true;
      outCtx.imageSmoothingQuality = "high";
      outCtx.drawImage(art, 0, 0);
      drawStars(outCtx, W, H, true);

      const blob = await new Promise((resolve, reject) => {
        out.toBlob((result) => {
          if (result) resolve(result);
          else reject(new Error("导出失败，请降低输出尺寸后重试"));
        }, "image/png");
      });

      const base = (state.imageName || "stardust").replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]/g, "-");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `stardust-${base}-${W}x${H}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast(`已导出 ${W} × ${H} PNG`);
    } catch (error) {
      console.error(error);
      toast(error.message || "导出失败，请再试一次", true);
    } finally {
      state.exporting = false;
      label.textContent = previousLabel;
      ui.exportBtn.classList.remove("is-busy");
      ui.exportBtn.removeAttribute("aria-busy");
      ui.loading.hidden = true;
    }
  }

  /* ------------------------------ binding ------------------------------ */

  function bindControls() {
    ui.density.addEventListener("input", () => {
      state.settings.density = Number(ui.density.value);
      ui.densityValue.textContent = ui.density.value;
      setRangeFill(ui.density);
      updateDensityNote();
      scheduleProcess();
    });

    ui.contrast.addEventListener("input", () => {
      state.settings.contrast = Number(ui.contrast.value);
      ui.contrastValue.textContent = ui.contrast.value;
      setRangeFill(ui.contrast);
      scheduleProcess();
    });

    ui.glow.addEventListener("input", () => {
      state.settings.glow = Number(ui.glow.value);
      ui.glowValue.textContent = ui.glow.value;
      setRangeFill(ui.glow);
      scheduleProcess();
    });

    ui.bloom.addEventListener("input", () => {
      state.settings.bloom = Number(ui.bloom.value);
      ui.bloomValue.textContent = ui.bloom.value;
      setRangeFill(ui.bloom);
      scheduleProcess();
    });

    ui.shapeGroup.addEventListener("click", (event) => {
      const button = event.target.closest(".shape-btn");
      if (!button) return;
      state.settings.shape = button.dataset.shape;
      ui.shapeGroup.querySelectorAll(".shape-btn").forEach((btn) => {
        btn.classList.toggle("is-active", btn === button);
      });
      scheduleProcess();
    });

    [ui.darkColor, ui.lightColor].forEach((input) => {
      input.addEventListener("input", () => {
        setCustomColor(input.id === "darkColor" ? "dark" : "light", input.value);
      });
    });

    ui.starCount.addEventListener("input", updateStarsFromRange);

    ui.starSize.addEventListener("input", () => {
      state.settings.starSize = Number(ui.starSize.value);
      ui.starSizeValue.textContent = `${ui.starSize.value}%`;
      setRangeFill(ui.starSize);
      renderFinal();
    });

    ui.scatterBtn.addEventListener("click", scatterStars);
    ui.clearStarsBtn.addEventListener("click", clearStars);
    ui.resetBtn.addEventListener("click", resetAll);

    ui.presetGrid.addEventListener("click", (event) => {
      const button = event.target.closest(".preset");
      if (!button) return;
      applyPreset(button.dataset.preset);
    });

    ui.exportSizeGroup.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-size]");
      if (!button) return;
      state.settings.exportSize = Number(button.dataset.size);
      ui.exportSizeGroup.querySelectorAll("button").forEach((btn) => {
        btn.classList.toggle("is-active", btn === button);
      });
    });

    ui.importBtn.addEventListener("click", openFilePicker);
    ui.uploadTile.addEventListener("click", openFilePicker);
    ui.fileInput.addEventListener("change", () => {
      const file = ui.fileInput.files?.[0];
      if (file) readFile(file);
      ui.fileInput.value = "";
    });

    ui.exportBtn.addEventListener("click", exportPng);

    // Hold to compare.
    ui.compareBtn.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      ui.compareBtn.setPointerCapture?.(event.pointerId);
      setComparison(true);
    });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((name) => {
      window.addEventListener(name, () => {
        if (state.comparing) setComparison(false);
      });
    });
    ui.compareBtn.addEventListener("keydown", (event) => {
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        setComparison(true);
      }
    });
    ui.compareBtn.addEventListener("keyup", (event) => {
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        setComparison(false);
      }
    });
    ui.compareBtn.addEventListener("blur", () => {
      if (state.comparing) setComparison(false);
    });

    canvas.addEventListener("pointerdown", onCanvasPointerDown);
    canvas.addEventListener("pointermove", onCanvasPointerMove);
    canvas.addEventListener("pointerup", onCanvasPointerUp);
    canvas.addEventListener("pointercancel", onCanvasPointerUp);
    canvas.addEventListener("pointerleave", onCanvasPointerLeave);
    canvas.addEventListener("dblclick", onCanvasDoubleClick);

    window.addEventListener("paste", (event) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            readFile(file);
            break;
          }
        }
      }
    });

    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && state.comparing) setComparison(false);
    });
  }

  function init() {
    bindControls();
    bindDropZone();
    syncControls();

    if (!window.SAMPLE_IMAGE) {
      ui.loading.hidden = true;
      toast("请先导入一张图片", true);
      return;
    }

    loadImage(window.SAMPLE_IMAGE, "星屑样本.jpg", false);
  }

  init();
})();

