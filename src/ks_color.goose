// CSS colours: every notation, in the space it names, down to the pixels'.
import ks_css;
import es_math;

// Spaces
const CS_SRGB: i64 = 0;
const CS_LINEAR: i64 = 1;
const CS_P3: i64 = 2;
const CS_P3_LINEAR: i64 = 3;
const CS_A98: i64 = 4;
const CS_PROPHOTO: i64 = 5;
const CS_REC2020: i64 = 6;
const CS_XYZ: i64 = 7;
const CS_XYZ50: i64 = 8;
const CS_LAB: i64 = 9;
const CS_LCH: i64 = 10;
const CS_OKLAB: i64 = 11;
const CS_OKLCH: i64 = 12;
const CS_HSL: i64 = 13;
const CS_HWB: i64 = 14;

const M_SRGB: f64[9] = [0.41239079926595934, 0.357584339383878, 0.1804807884018343, 0.21263900587151027, 0.715168678767756, 0.07219231536073371, 0.01933081871559182, 0.11919477979462598, 0.9505321522496607];
const M_P3: f64[9] = [0.48657094864821615, 0.26566769316909306, 0.19821728523436247, 0.2289745640697488, 0.6917385218365064, 0.079286914093745, 0.0, 0.04511338185890264, 1.043944368900976];
const M_A98: f64[9] = [0.5766690429101305, 0.1855582379065463, 0.1882286462349947, 0.29734497525053605, 0.6273635662554661, 0.0752914584939978, 0.02703136138641234, 0.07068885253582723, 0.9913375368376388];
const M_PROPHOTO: f64[9] = [0.7977666449006423, 0.13518129740053308, 0.0313477341283922, 0.2880748288194013, 0.711835234241873, 0.00008993693872564, 0.0, 0.0, 0.8251046025104602];
const M_REC2020: f64[9] = [0.6369580483012914, 0.14461690358620832, 0.1688809751641721, 0.2627002120112671, 0.6779980715188708, 0.05930171646986196, 0.0, 0.028072693049087428, 1.060985057710791];
const M_D50: f64[9] = [0.955473421488075, -0.02309845494876471, 0.06325924320057072, -0.0283697093338637, 1.0099953980813041, 0.021041441191917323, 0.012314014864481998, -0.020507649298898964, 1.330365926242124];
const M_OK1: f64[9] = [0.819022437996703, 0.3619062600528904, -0.1288737815209879, 0.0329836539323885, 0.9292868615863434, 0.0361446663506424, 0.0481771893596242, 0.2642395317527308, 0.6335478284694309];
const M_OK2: f64[9] = [0.210454268309314, 0.7936177747023054, -0.0040720430116193, 1.9779985324311684, -2.4285922420485799, 0.450593709617411, 0.0259040424655478, 0.7827717124575296, -0.8086757549230774];

fn m3_mul(m: f64[9], x: f64, y: f64, z: f64) -> f64, f64, f64 {
    return m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z;
}
fn m3_undo(m: f64[9], x: f64, y: f64, z: f64) -> f64, f64, f64 {
    let t = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
    let a = (m[4] * m[8] - m[5] * m[7]) * x + (m[2] * m[7] - m[1] * m[8]) * y + (m[1] * m[5] - m[2] * m[4]) * z;
    let b = (m[5] * m[6] - m[3] * m[8]) * x + (m[0] * m[8] - m[2] * m[6]) * y + (m[2] * m[3] - m[0] * m[5]) * z;
    let c = (m[3] * m[7] - m[4] * m[6]) * x + (m[1] * m[6] - m[0] * m[7]) * y + (m[0] * m[4] - m[1] * m[3]) * z;
    return a / t, b / t, c / t;
}
fn m_cube_root(x: f64) -> f64 { if x < 0.0 { return 0.0 - m_pow(0.0 - x, 1.0 / 3.0); } if x == 0.0 { return 0.0; } return m_pow(x, 1.0 / 3.0); }
// A space's component to light, and back.
fn col_light(sp: i64, v: f64) -> f64 {
    let x = abs_f(v);
    var r = x;
    if sp == CS_SRGB || sp == CS_P3 { if x <= 0.04045 { r = x / 12.92; } else { r = m_pow((x + 0.055) / 1.055, 2.4); } }
    else if sp == CS_A98 { r = m_pow(x, 563.0 / 256.0); }
    else if sp == CS_PROPHOTO { if x <= 0.03125 { r = x / 16.0; } else { r = m_pow(x, 1.8); } }
    else if sp == CS_REC2020 { r = m_pow(x, 2.4); }
    if v < 0.0 { return 0.0 - r; }
    return r;
}
fn col_shade(sp: i64, v: f64) -> f64 {
    let x = abs_f(v);
    var r = x;
    if sp == CS_SRGB || sp == CS_P3 { if x <= 0.0031308 { r = x * 12.92; } else { r = 1.055 * m_pow(x, 1.0 / 2.4) - 0.055; } }
    else if sp == CS_A98 { r = m_pow(x, 256.0 / 563.0); }
    else if sp == CS_PROPHOTO { if x < 1.0 / 512.0 { r = x * 16.0; } else { r = m_pow(x, 1.0 / 1.8); } }
    else if sp == CS_REC2020 { r = m_pow(x, 1.0 / 2.4); }
    if v < 0.0 { return 0.0 - r; }
    return r;
}
fn col_turn(h: f64) -> f64 { return h - floor(h / 360.0) * 360.0; }
fn hsl_rgb(h: f64, s: f64, l: f64) -> f64, f64, f64 {
    let t = col_turn(h) / 30.0;
    let k = s * min(l, 1.0 - l);
    var v: f64[3] = [0.0, 8.0, 4.0];
    for i in 3 { var n = v[i] + t; if n >= 12.0 { n -= 12.0; } v[i] = l - k * max(-1.0, min(min(n - 3.0, 9.0 - n), 1.0)); }
    return v[0], v[1], v[2];
}
fn hwb_rgb(h: f64, w: f64, b: f64) -> f64, f64, f64 {
    if w + b >= 1.0 { let g = w / (w + b); return g, g, g; }
    let r, g, bl = hsl_rgb(h, 1.0, 0.5);
    let k = 1.0 - w - b;
    return r * k + w, g * k + w, bl * k + w;
}
fn rgb_hsl(r: f64, g: f64, b: f64) -> f64, f64, f64 {
    let hi = max(r, max(g, b)); let lo = min(r, min(g, b));
    let d = hi - lo; let l = (hi + lo) / 2.0;
    if d <= 0.000000000001 { return 0.0, 0.0, l; }
    var s = 0.0; var h = 0.0;
    if l != 0.0 && l != 1.0 { s = (hi - l) / min(l, 1.0 - l); }
    if hi == r { h = (g - b) / d + 6.0; } else if hi == g { h = (b - r) / d + 2.0; } else { h = (r - g) / d + 4.0; }
    h = h * 60.0;
    if s < 0.0 { h += 180.0; s = 0.0 - s; }
    return col_turn(h), s, l;
}
fn col_matrix(sp: i64) -> f64[9] {
    if sp == CS_P3 || sp == CS_P3_LINEAR { return M_P3; }
    if sp == CS_A98 { return M_A98; }
    if sp == CS_PROPHOTO { return M_PROPHOTO; }
    if sp == CS_REC2020 { return M_REC2020; }
    return M_SRGB;
}
fn col_cart(c: f64, h: f64) -> f64, f64 { let t = h * 3.141592653589793 / 180.0; return c * m_cos(t), c * m_sin(t); }
fn col_xyz(sp: i64, a: f64, b: f64, c: f64) -> f64, f64, f64 {
    var x = a; var y = b; var z = c;
    if sp == CS_HSL { let r, g, bl = hsl_rgb(a, b / 100.0, c / 100.0); x = r; y = g; z = bl; }
    if sp == CS_HWB { let r, g, bl = hwb_rgb(a, b / 100.0, c / 100.0); x = r; y = g; z = bl; }
    if sp <= CS_REC2020 || sp >= CS_HSL {
        var k = sp;
        if sp >= CS_HSL { k = CS_SRGB; }
        let m = col_matrix(k);
        let p, q, r = m3_mul(m, col_light(k, x), col_light(k, y), col_light(k, z));
        if sp != CS_PROPHOTO { return p, q, r; }
        let d = M_D50;
        let u, v, w = m3_mul(d, p, q, r);
        return u, v, w;
    }
    if sp == CS_XYZ { return a, b, c; }
    if sp == CS_LCH || sp == CS_OKLCH { let p, q = col_cart(b, c); y = p; z = q; }
    if sp == CS_LAB || sp == CS_LCH {
        let e = 216.0 / 24389.0; let k = 24389.0 / 27.0;
        let f1 = (x + 16.0) / 116.0; let f0 = y / 500.0 + f1; let f2 = f1 - z / 200.0;
        var p = f0 * f0 * f0; var q = f1 * f1 * f1; var r = f2 * f2 * f2;
        if p <= e { p = (116.0 * f0 - 16.0) / k; }
        if x <= k * e { q = x / k; }
        if r <= e { r = (116.0 * f2 - 16.0) / k; }
        x = p * 0.3457 / 0.3585; y = q; z = r * (1.0 - 0.3457 - 0.3585) / 0.3585;
    }
    if sp == CS_LAB || sp == CS_LCH || sp == CS_XYZ50 { let d = M_D50; let u, v, w = m3_mul(d, x, y, z); return u, v, w; }
    let o2 = M_OK2;
    let p, q, r = m3_undo(o2, x, y, z);
    let o1 = M_OK1;
    let u, v, w = m3_undo(o1, p * p * p, q * q * q, r * r * r);
    return u, v, w;
}
fn col_polar(a: f64, b: f64, e: f64) -> f64, f64 {
    let c = sqrt(a * a + b * b);
    if c < e { return c, 0.0; }
    return c, col_turn(m_atan2(b, a) * 180.0 / 3.141592653589793);
}
// A colour in another space, its missing components 0.
fn col_to(q: Col, sp: i64) -> Col {
    if q.sp == sp { return Col { ok: true, sp: sp, a: q.a, b: q.b, c: q.c, al: q.al }; }
    if sp == CS_SRGB && q.sp == CS_HSL {
        let r, g, b = hsl_rgb(q.a, q.b / 100.0, q.c / 100.0);
        return Col { ok: true, sp: sp, a: r, b: g, c: b, al: q.al };
    }
    let x, y, z = col_xyz(q.sp, q.a, q.b, q.c);
    var a = x; var b = y; var c = z;
    if sp <= CS_REC2020 || sp >= CS_HSL {
        var k = sp;
        if sp >= CS_HSL { k = CS_SRGB; }
        if sp == CS_PROPHOTO { let d = M_D50; let u, v, w = m3_undo(d, x, y, z); a = u; b = v; c = w; }
        let m = col_matrix(k);
        let p, g, r = m3_undo(m, a, b, c);
        a = col_shade(k, p); b = col_shade(k, g); c = col_shade(k, r);
        if sp == CS_HSL { let h, s, l = rgb_hsl(a, b, c); a = h; b = s * 100.0; c = l * 100.0; }
        if sp == CS_HWB { let h, _s, _l = rgb_hsl(a, b, c); let w = min(a, min(b, c)); let k2 = max(a, max(b, c)); a = h; b = w * 100.0; c = (1.0 - k2) * 100.0; }
    }
    else if sp == CS_XYZ50 { let d = M_D50; let u, v, w = m3_undo(d, x, y, z); a = u; b = v; c = w; }
    else if sp == CS_LAB || sp == CS_LCH {
        let d = M_D50;
        let u, v, w = m3_undo(d, x, y, z);
        let fx = lab_f(u * 0.3585 / 0.3457); let fy = lab_f(v); let fz = lab_f(w * 0.3585 / (1.0 - 0.3457 - 0.3585));
        a = 116.0 * fy - 16.0; b = 500.0 * (fx - fy); c = 200.0 * (fy - fz);
        if sp == CS_LCH { let ch, h = col_polar(b, c, 0.0015); b = ch; c = h; }
    }
    else if sp == CS_OKLAB || sp == CS_OKLCH {
        let o1 = M_OK1;
        let u, v, w = m3_mul(o1, x, y, z);
        let o2 = M_OK2;
        let p, g, r = m3_mul(o2, m_cube_root(u), m_cube_root(v), m_cube_root(w));
        a = p; b = g; c = r;
        if sp == CS_OKLCH { let ch, h = col_polar(b, c, 0.000004); b = ch; c = h; }
    }
    return Col { ok: true, sp: sp, a: a, b: b, c: c, al: q.al };
}
fn lab_f(v: f64) -> f64 { if v > 216.0 / 24389.0 { return m_cube_root(v); } return (24389.0 / 27.0 * v + 16.0) / 116.0; }
fn col_of_bytes(v: i64) -> Col {
    return Col { ok: true, sp: CS_SRGB, a: ((v >> 24) & 255) as f64 / 255.0, b: ((v >> 16) & 255) as f64 / 255.0, c: ((v >> 8) & 255) as f64 / 255.0, al: (v & 255) as f64 / 255.0 };
}
fn col_bytes(q: Col) -> i64 {
    let x = col_to(q, CS_SRGB);
    var al = q.al;
    if (q.none & 8) != 0 { al = 0.0; }
    return css_rgba(x.a * 255.0, x.b * 255.0, x.c * 255.0, al);
}
// The kind of thing component i of a space is: what may carry over from one
// space to another.
fn col_role(sp: i64, i: i64) -> i64 {
    if sp <= CS_XYZ50 { return 1 + i; }
    if sp == CS_LAB || sp == CS_OKLAB { if i == 0 { return 4; } return 4 + i; }
    if sp == CS_LCH || sp == CS_OKLCH { if i == 0 { return 4; } if i == 1 { return 7; } return 8; }
    if sp == CS_HSL { if i == 0 { return 8; } if i == 1 { return 7; } return 4; }
    if i == 0 { return 8; }
    return 8 + i;
}
fn col_hue(sp: i64) -> i64 { if sp == CS_LCH || sp == CS_OKLCH { return 2; } if sp >= CS_HSL { return 0; } return -1; }
// A colour in the space it's to be mixed in.
fn col_in(q: Col, sp: i64) -> Col {
    var r = col_to(q, sp);
    r.none = q.none & 8;
    for i in 3 { for j in 3 { if (q.none & (1 << j)) != 0 && col_role(q.sp, j) == col_role(sp, i) { r.none = r.none | (1 << i); } } }
    if q.sp != sp && col_hue(sp) >= 0 {
        var grey = r.b < 0.000004;
        if sp == CS_LCH { grey = r.b < 0.0015; }
        if sp == CS_HSL { grey = r.b < 0.001; }
        if sp == CS_HWB { grey = r.b + r.c >= 99.999; }
        if grey { r.none = r.none | (1 << col_hue(sp)); }
    }
    return r;
}
// p of x to 1 - p of y. how: 0 the shorter way around, 1 longer, 2
// increasing, 3 decreasing.
fn col_mix(x0: Col, y0: Col, sp: i64, how: i64, p: f64) -> Col {
    return col_interpolate(col_in(x0, sp), col_in(y0, sp), sp, how, p);
}
// Gradients convert each stop just once. Missing components still depend
// on the adjacent stop, which can differ on either side.
fn col_interpolate(x: Col, y: Col, sp: i64, how: i64, p: f64) -> Col {
    var a: f64[3] = [x.a, x.b, x.c];
    var b: f64[3] = [y.a, y.b, y.c];
    var none = x.none & y.none;
    for i in 3 {
        if (x.none & (1 << i)) != 0 { a[i] = b[i]; }
        else if (y.none & (1 << i)) != 0 { b[i] = a[i]; }
    }
    var al = x.al; var bl = y.al;
    if (x.none & 8) != 0 { al = bl; } else if (y.none & 8) != 0 { bl = al; }
    let hue = col_hue(sp);
    if hue >= 0 {
        let d = b[hue] - a[hue];
        if how == 0 { if d > 180.0 { a[hue] += 360.0; } else if d < -180.0 { b[hue] += 360.0; } }
        else if how == 1 { if d > 0.0 && d < 180.0 { a[hue] += 360.0; } else if d > -180.0 && d <= 0.0 { b[hue] += 360.0; } }
        else if how == 2 { if d < 0.0 { b[hue] += 360.0; } }
        else if d > 0.0 { a[hue] += 360.0; }
    }
    let q = 1.0 - p;
    var o = al * p + bl * q;
    if (none & 8) != 0 { o = 1.0; al = 1.0; bl = 1.0; }
    var r: f64[3] = [0.0; 3];
    for i in 3 {
        if i == hue { r[i] = col_turn(a[i] * p + b[i] * q); }
        else if o == 0.0 { r[i] = a[i] * p + b[i] * q; }
        else { r[i] = (a[i] * al * p + b[i] * bl * q) / o; }
    }
    return Col { ok: true, sp: sp, a: r[0], b: r[1], c: r[2], al: o, none: none };
}
fn col_hue_mode(es: const Es&, s: i64) -> i64 {
    if str_eq_ascii(es, s, "shorter") { return 0; }
    if str_eq_ascii(es, s, "longer") { return 1; }
    if str_eq_ascii(es, s, "increasing") { return 2; }
    if str_eq_ascii(es, s, "decreasing") { return 3; }
    return -1;
}
fn col_space(es: const Es&, s: i64) -> i64 {
    if str_eq_ascii(es, s, "srgb") || str_eq_ascii(es, s, "rgb") || str_eq_ascii(es, s, "rgba") { return CS_SRGB; }
    if str_eq_ascii(es, s, "srgb-linear") { return CS_LINEAR; }
    if str_eq_ascii(es, s, "display-p3") { return CS_P3; }
    if str_eq_ascii(es, s, "display-p3-linear") { return CS_P3_LINEAR; }
    if str_eq_ascii(es, s, "a98-rgb") { return CS_A98; }
    if str_eq_ascii(es, s, "prophoto-rgb") { return CS_PROPHOTO; }
    if str_eq_ascii(es, s, "rec2020") { return CS_REC2020; }
    if str_eq_ascii(es, s, "xyz") || str_eq_ascii(es, s, "xyz-d65") { return CS_XYZ; }
    if str_eq_ascii(es, s, "xyz-d50") { return CS_XYZ50; }
    if str_eq_ascii(es, s, "lab") { return CS_LAB; }
    if str_eq_ascii(es, s, "lch") { return CS_LCH; }
    if str_eq_ascii(es, s, "oklab") { return CS_OKLAB; }
    if str_eq_ascii(es, s, "oklch") { return CS_OKLCH; }
    if str_eq_ascii(es, s, "hsl") || str_eq_ascii(es, s, "hsla") { return CS_HSL; }
    if str_eq_ascii(es, s, "hwb") { return CS_HWB; }
    return -1;
}
// Is this function a colour?
fn col_is(es: const Es&, s: i64) -> bool {
    let k = col_space(es, s);
    if k >= 0 && k != CS_XYZ && k != CS_XYZ50 && !(k >= 1 && k <= 6) { return !str_eq_ascii(es, s, "srgb"); }
    return str_eq_ascii(es, s, "color") || str_eq_ascii(es, s, "color-mix") || str_eq_ascii(es, s, "light-dark") || str_eq_ascii(es, s, "contrast-color") || str_eq_ascii(es, s, "alpha");
}
// Names of system colours, with what they are on a light page and a dark one.
const SYSTEM_COLORS = "accentcolor 0075ff 0075ff;accentcolortext ffffff ffffff;activetext ff0000 ff9e9e;buttonborder 000000 ffffff;buttonface efefef 6b6b6b;buttontext 000000 ffffff;canvas ffffff 121212;canvastext 000000 ffffff;field ffffff 3b3b3b;fieldtext 000000 ffffff;graytext 808080 808080;highlight 0041c6 0041c6;highlighttext ffffff ffffff;linktext 0000ee 9e9eff;mark ffff00 ffff00;marktext 000000 000000;selecteditem 1967d2 99c8ff;selecteditemtext ffffff 3b3b3b;visitedtext 551a8b d0adf0;activeborder 000000 ffffff;activecaption 000000 ffffff;appworkspace ffffff 121212;background ffffff 121212;buttonhighlight efefef 6b6b6b;buttonshadow efefef 6b6b6b;captiontext 000000 ffffff;inactiveborder 000000 ffffff;inactivecaption ffffff 121212;inactivecaptiontext 808080 808080;infobackground ffffff 121212;infotext 000000 ffffff;menu ffffff 121212;menutext 000000 ffffff;scrollbar ffffff 121212;threeddarkshadow 000000 ffffff;threedface efefef 6b6b6b;threedhighlight 000000 ffffff;threedlightshadow 000000 ffffff;threedshadow 000000 ffffff;window ffffff 121212;windowframe 000000 ffffff;windowtext 000000 ffffff;-webkit-link 0000ee 9e9eff;-webkit-focus-ring-color 101010 ffffff;-webkit-activelink ff0000 ff9e9e;-webkit-text 000000 ffffff;";
// 0xRRGGBBAA, or -1.
fn col_system(es: Es&, name: i64, dark: bool) -> i64 {
    if es.col_names.len == 0 {
        es.col_names.push(0);
        let t = SYSTEM_COLORS;
        var i: i64 = 0;
        while i < t.len {
            let e = css_word_end(t, i);
            let a = atom(es, t[i..e]);
            var v: i64 = 0;
            for k in (e + 1)..(e + 7) { v = v * 16 + css_hex(t[k] as i64); }
            var w: i64 = 0;
            for k in (e + 8)..(e + 14) { w = w * 16 + css_hex(t[k] as i64); }
            let alpha = if str_eq_ascii(es, a, "highlight") { 204 } else { 255 };
            es.col_light.insert(a, v * 256 + alpha);
            es.col_dark.insert(a, w * 256 + alpha);
            i = e + 15;
        }
    }
    if dark { return dict_or(es.col_dark, name, -1); }
    return dict_or(es.col_light, name, -1);
}
// The colour a token is, with es.col_cur the current colour and es.col_night
// whether the page is dark here.
recursive fn col_token(es: Es&, t: VTok) -> Col {
    if t.t == VT_HASH { let v = css_color(es, t); if v < 0 { return Col { ok: false }; } return col_of_bytes(v); }
    if t.t == VT_IDENT {
        if t.s == W_CURRENTCOLOR { return col_of_bytes(es.col_cur); }
        let v = css_color(es, t);
        if v >= 0 { return col_of_bytes(v); }
        let s = col_system(es, t.s, es.col_night);
        if s >= 0 { return col_of_bytes(s); }
        return Col { ok: false };
    }
    if t.t != VT_FUNC || !col_is(es, t.s) { return Col { ok: false }; }
    if str_eq_ascii(es, t.s, "color-mix") { return col_mixed(es, t); }
    let m = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let end = es.vt.len;
    if end == m { return Col { ok: false }; }
    var r = Col { ok: false };
    if str_eq_ascii(es, t.s, "light-dark") {
        if end - m == 3 && es.vt[m + 1].t == VT_CHAR && es.vt[m + 1].s == ',' {
            let x = es.vt[m]; let y = es.vt[m + 2];
            let a = col_token(es, x); let b = col_token(es, y);
            if a.ok && b.ok { r = a; if es.col_night { r = b; } }
        }
    }
    else if str_eq_ascii(es, t.s, "contrast-color") {
        let x = es.vt[m];
        let a = col_token(es, x);
        if a.ok && end == m + 1 {
            let _x, y, _z = col_xyz(a.sp, a.a, a.b, a.c);
            r = Col { ok: true };
            if 1.05 / (y + 0.05) >= (y + 0.05) / 0.05 { r = Col { ok: true, a: 1.0, b: 1.0, c: 1.0 }; }
        }
    }
    else { r = col_parts(es, t.s, m, end); }
    es.vt.resize(m);
    return r;
}
// The colour function `name` has the tokens m..end in it.
recursive fn col_parts(es: Es&, name: i64, m: i64, end: i64) -> Col {
    var i = m;
    var origin = Col { ok: false };
    if es.vt[i].t == VT_IDENT && str_eq_ascii(es, es.vt[i].s, "from") {
        if i + 1 >= end { return Col { ok: false }; }
        let o = es.vt[i + 1];
        origin = col_token(es, o);
        if !origin.ok { return Col { ok: false }; }
        i += 2;
    }
    let same = str_eq_ascii(es, name, "alpha");
    var sp = col_space(es, name);
    if same { if !origin.ok { return Col { ok: false }; } sp = origin.sp; }
    let plain = str_eq_ascii(es, name, "color");
    if plain {
        if i >= end || es.vt[i].t != VT_IDENT { return Col { ok: false }; }
        sp = col_space(es, es.vt[i].s);
        if sp < 0 || sp > CS_XYZ50 || str_eq_ascii(es, es.vt[i].s, "rgb") || str_eq_ascii(es, es.vt[i].s, "rgba") { return Col { ok: false }; }
        i += 1;
    }
    let bytes = sp == CS_SRGB && !plain && !same;
    let was = es.chan;
    if origin.ok {
        let k = col_to(origin, sp);
        var z = 1.0;
        if bytes { z = 255.0; }
        var ch = Chan { on: true, k: col_letters(sp), a: k.a * z, b: k.b * z, c: k.c * z, al: origin.al };
        if (origin.none & 8) != 0 { ch.al = 0.0; }
        es.chan = ch;
    }
    var v: f64[4] = [0.0, 0.0, 0.0, 1.0];
    if origin.ok { v[3] = origin.al; }
    var none: i64 = origin.none & 8;
    var n: i64 = 0;
    if same { v[0] = origin.a; v[1] = origin.b; v[2] = origin.c; none = origin.none; n = 3; }
    var bad = false;
    var slash = false; var comma = false;
    while i < end && !bad {
        let t = es.vt[i];
        i += 1;
        if t.t == VT_CHAR {
            if t.s == '/' { if slash || n != 3 { bad = true; } slash = true; }
            else if t.s == ',' { if origin.ok || slash || (sp != CS_SRGB && sp != CS_HSL) || plain { bad = true; } comma = true; }
            else { bad = true; }
            continue;
        }
        if n >= 4 || (n == 3 && !slash && !comma) { bad = true; continue; }
        let hue = n < 3 && n == col_hue(sp);
        // what a percentage is of
        var base = 1.0;
        if n < 3 {
            if bytes { base = 255.0; }
            else if sp == CS_HSL || sp == CS_HWB { base = 100.0; }
            else if sp == CS_LAB { base = 125.0; if n == 0 { base = 100.0; } }
            else if sp == CS_LCH { base = 150.0; if n == 0 { base = 100.0; } }
            else if sp == CS_OKLAB || sp == CS_OKLCH { base = 0.4; if n == 0 { base = 1.0; } }
        }
        var x = 0.0;
        if t.t == VT_NUM { x = t.a; }
        else if t.t == VT_DIM && t.s == U_PCT { if hue { bad = true; } x = t.a * base / 100.0; }
        else if t.t == VT_DIM { if !hue || !css_angle(t.s) { bad = true; } else { x = tm_angle(es, t) * 180.0 / 3.141592653589793; } }
        else if t.t == VT_IDENT && str_eq_ascii(es, t.s, "none") { if comma { bad = true; } if n < 3 { none = none | (1 << n); } else { none = none | 8; } }
        else if t.t == VT_IDENT && chan_has(es, t.s) { x = chan_at(es, t.s); }
        else if t.t == VT_FUNC && css_is_math(es, t.s) {
            x = css_calc_tok(es, t, es.root_fs, base);
        }
        else { bad = true; }
        if x - x != 0.0 { x = 0.0; }
        if n < 3 { v[n] = x; } else { v[3] = x; if !(t.t == VT_IDENT && str_eq_ascii(es, t.s, "none")) { none = none & 7; } }
        n += 1;
    }
    es.chan = was;
    if bad || n < 3 || (slash && n < 4) { return Col { ok: false }; }
    v[3] = max(0.0, min(1.0, v[3]));
    if bytes {
        for j in 3 { if !origin.ok { v[j] = max(0.0, min(255.0, v[j])); } v[j] = v[j] / 255.0; }
    }
    if (sp == CS_HSL || sp == CS_HWB) && !same {
        if sp == CS_HSL { v[1] = max(0.0, v[1]); }
        if origin.ok {
            var r = 0.0; var g = 0.0; var b = 0.0;
            if sp == CS_HSL { let p, q, s = hsl_rgb(v[0], v[1] / 100.0, v[2] / 100.0); r = p; g = q; b = s; } else { let p, q, s = hwb_rgb(v[0], v[1] / 100.0, v[2] / 100.0); r = p; g = q; b = s; }
            return Col { ok: true, sp: CS_SRGB, a: r, b: g, c: b, al: v[3], none: none & 8 };
        }
    }
    if sp == CS_LAB || sp == CS_LCH { v[0] = max(0.0, min(100.0, v[0])); }
    if sp == CS_OKLAB || sp == CS_OKLCH { v[0] = max(0.0, min(1.0, v[0])); }
    if sp == CS_LCH || sp == CS_OKLCH { v[1] = max(0.0, v[1]); v[2] = col_turn(v[2]); }
    return Col { ok: true, sp: sp, a: v[0], b: v[1], c: v[2], al: v[3], none: none };
}
recursive fn col_mixed(es: Es&, t: VTok) -> Col {
    let m = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let end = es.vt.len;
    var sp: i64 = CS_OKLAB;
    var how: i64 = 0;
    var i = m;
    var bad = end == m;
    if !bad && es.vt[i].t == VT_IDENT && str_eq_ascii(es, es.vt[i].s, "in") {
        i += 1;
        if i < end && es.vt[i].t == VT_IDENT { sp = col_space(es, es.vt[i].s); i += 1; } else { bad = true; }
        if sp < 0 { bad = true; }
        if i < end && es.vt[i].t == VT_IDENT {
            how = col_hue_mode(es, es.vt[i].s);
            if how < 0 { bad = true; }
            i += 2;
        }
        if i < end && es.vt[i].t == VT_CHAR && es.vt[i].s == ',' { i += 1; } else { bad = true; }
    }
    // each colour's share; those without one split what's left
    let at = es.col_stack.len;
    var given = 0.0;
    var open: i64 = 0;
    while i < end && !bad {
        var c = Col { ok: false };
        var w = -1.0;
        while i < end && !(es.vt[i].t == VT_CHAR && es.vt[i].s == ',') {
            let q = es.vt[i];
            if q.t == VT_DIM && q.s == U_PCT { w = q.a; }
            else if q.t == VT_FUNC && css_is_math(es, q.s) { w = max(0.0, min(100.0, css_calc_tok(es, q, es.root_fs, 100.0))); }
            else if c.ok { bad = true; }
            else { c = col_token(es, q); }
            i += 1;
        }
        i += 1;
        if !c.ok || w > 100.0 { bad = true; }
        if w < 0.0 { open += 1; } else { given += w; }
        es.col_stack.push(ColShare { c: c, w: w });
    }
    es.vt.resize(m);
    let n = es.col_stack.len - at;
    var sum = 0.0;
    for k in n {
        var w = es.col_stack[at + k].w;
        if w < 0.0 { w = max(0.0, 100.0 - given) / (open as f64); es.col_stack[at + k].w = w; }
        sum += w;
    }
    if bad || n == 0 || sum <= 0.0 { es.col_stack.resize(at); return Col { ok: false }; }
    var r = es.col_stack[at].c;
    var got = es.col_stack[at].w;
    for k in 1..n {
        let q = es.col_stack[at + k];
        got += q.w;
        var p = 0.0;
        if got > 0.0 { p = (got - q.w) / got; }
        r = col_mix(r, q.c, sp, how, p);
    }
    if sum < 100.0 { r.al = r.al * sum / 100.0; }
    es.col_stack.resize(at);
    return r;
}
fn css_angle(u: i64) -> bool { return u == U_DEG || u == U_RAD || u == U_TURN || u == U_GRAD; }
// The names of a space's components: 0 r g b, 1 x y z, 2 l a b, 3 l c h,
// 4 h s l, 5 h w b.
fn col_letters(sp: i64) -> i64 {
    if sp <= CS_REC2020 { return 0; }
    if sp <= CS_XYZ50 { return 1; }
    if sp == CS_LAB || sp == CS_OKLAB { return 2; }
    if sp == CS_LCH || sp == CS_OKLCH { return 3; }
    if sp == CS_HSL { return 4; }
    return 5;
}
fn chan_index(es: const Es&, name: i64) -> i64 {
    if !es.chan.on { return -1; }
    if str_eq_ascii(es, name, "alpha") { return 3; }
    let s = es.strs[name];
    if s.len != 1 { return -1; }
    let c = es.units[s.start] as i64;
    let t = "rgbxyzlablchhslhwb";
    for i in 3 { if t[es.chan.k * 3 + i] as i64 == c { return i; } }
    return -1;
}
fn chan_has(es: const Es&, name: i64) -> bool { return chan_index(es, name) >= 0; }
fn chan_at(es: const Es&, name: i64) -> f64 {
    let i = chan_index(es, name);
    if i == 0 { return es.chan.a; }
    if i == 1 { return es.chan.b; }
    if i == 2 { return es.chan.c; }
    return es.chan.al;
}
// Is a dark page what an element asked for?
fn s_night(es: const Es&, st: i64) -> bool {
    if st < 0 { return false; }
    let v = es.cvals[es.styles[st].values + X_COLOR_SCHEME];
    if v.k != CV_STR && v.k != CV_KW { return false; }
    return has_word(es, v.s, "dark") && (es.dark || !has_word(es, v.s, "light"));
}
// A colour kept as its text, for an element of style st whose current colour
// is cur: 0xRRGGBBAA.
fn col_text(es: Es&, s: i64, cur: i64, st: i64) -> i64 {
    let q = es.strs[s];
    let has_rand = units_have(es, q.start, q.start + q.len, "random(");
    let night = s_night(es, st);
    var key = (s << 33) | (cur << 1);
    if night { key = key | 1; }
    if !has_rand {
        let hit = es.col_memo.get(key);
        if hit { return hit; }
    }
    let prev_node = es.cx_node; let prev_st = es.cx_st; let prev_lh = es.cx_lh;
    es.cx_node = es.styles[st].node; es.cx_st = st; es.cx_lh = st;
    // A container unit or sibling function inside a channel depends on
    // the element and layout. Its result cannot share the global key.
    let dependent = es.node_dependent;
    es.node_dependent = false;
    es.col_cur = cur;
    es.col_night = night;
    let m = es.vt.len;
    css_tokens(es, q.start, q.start + q.len);
    var r: i64 = 0;
    if es.vt.len > m { let t = es.vt[m]; let c = col_token(es, t); if c.ok { r = col_bytes(c); } }
    es.vt.resize(m);
    es.cx_node = prev_node; es.cx_st = prev_st; es.cx_lh = prev_lh;
    if !has_rand && !es.node_dependent { es.col_memo.insert(key, r); }
    es.node_dependent = dependent || es.node_dependent;
    return r;
}
// A colour among other things in a value: 0xRRGGBBAA, or -1.
fn s_color_tok(es: Es&, st: i64, t: VTok) -> i64 {
    if t.t != VT_IDENT && t.t != VT_HASH && t.t != VT_FUNC { return -1; }
    let v = css_color(es, t);
    if v >= 0 { return v; }
    es.col_cur = s_color_own(es, st);
    es.col_night = s_night(es, st);
    let c = col_token(es, t);
    if !c.ok { return -1; }
    return col_bytes(c);
}
// Does a colour's text say something that depends on the element it's for?
fn col_settles(es: Es&, s: i64, own: bool) -> bool {
    let q = es.strs[s];
    let m = es.vt.len;
    css_tokens(es, q.start, q.start + q.len);
    if es.vt.len == m { return false; }
    let t = es.vt[m];
    es.vt.resize(m);
    return t.t == VT_IDENT || has_word(es, s, "light-dark") || has_word(es, s, "LIGHT-DARK") || (own && (has_word(es, s, "urrent") || has_word(es, s, "URRENT")));
}
fn col_resolve_str(es: Es&, st: i64, s: i64, cur: i64, single: bool) -> i64 {
    let q = es.strs[s];
    let m = es.vt.len;
    css_tokens(es, q.start, q.start + q.len);
    let end = es.vt.len;
    var changed = false;
    var out_lo: i64 = -1;
    var last = q.start;
    es.col_cur = cur;
    es.col_night = s_night(es, st);
    for i in m..end {
        let t = es.vt[i];
        var check = false;
        if t.t == VT_IDENT && t.s != W_NONE && t.s != W_INSET && t.s != W_CURRENTCOLOR && t.s != W_TRANSPARENT && !str_eq_ascii(es, t.s, "context-fill") && !str_eq_ascii(es, t.s, "context-stroke") && css_color(es, t) < 0 { check = true; }
        else if t.t == VT_FUNC && str_eq_ascii(es, t.s, "light-dark") { check = true; }
        if !check { continue; }
        let c = col_token(es, t);
        if !c.ok { continue; }
        let bytes = col_bytes(c);
        if single {
            es.vt.resize(m);
            let u0 = es.units.len;
            css_units_color(es, bytes);
            return str_from_tail(es, u0);
        }
        if !changed { changed = true; out_lo = es.units.len; }
        let tok_lo = if t.t == VT_FUNC { t.lo - es.strs[t.s].len - 1 } else { t.lo };
        let tok_hi = if t.t == VT_FUNC { t.hi + 1 } else { t.hi };
        for k in last..tok_lo { es.units.push(es.units[k]); }
        css_units_color(es, bytes);
        last = tok_hi;
    }
    es.vt.resize(m);
    if !changed { return -1; }
    for k in last..(q.start + q.len) { es.units.push(es.units[k]); }
    return str_from_tail(es, out_lo);
}
// A color function with the inherited color in the place of `currentcolor`, or
// -1 for anything else.
fn color_told(es: Es&, s: i64, cur: i64) -> i64 {
    let q = es.strs[s];
    let word: const u8[:] = "currentcolor";
    if q.len == 0 || es.units[q.start + q.len - 1] as i64 != ')' { return -1; }
    let u0 = es.units.len;
    var i: i64 = 0;
    while i < q.len {
        var same = i + word.len <= q.len;
        if same { for c, k in word { if ascii_lower(es.units[q.start + i + k] as i64) != c as i64 { same = false; break; } } }
        if same { css_units_color(es, cur); i += word.len; }
        else { es.units.push(es.units[q.start + i]); i += 1; }
    }
    return intern(es, str_from_tail(es, u0));
}
// What colours with light-dark() and the like are on this element; what
// inherits them gets that.
fn style_colors(es: Es&, st: i64) {
    for p in NX {
        if es.css_types[p] == 'c' {
            let v = es.cvals[es.styles[st].values + p];
            if v.k != CV_STR { continue; }
            // Typed OM can still need the winning relative expression
            // after paint has resolved light-dark() to a concrete color.
            if p != X_COLOR {
                let q = es.strs[v.s];
                if q.len > 16 && units_have(es, q.start, q.start + q.len, "currentcolor") &&
                   units_have(es, q.start, q.start + q.len, "from") {
                    style_keep(es, st, es.css_names[p], v.s);
                }
            }
            if !col_settles(es, v.s, p == X_COLOR) { continue; }
            var cur: i64 = 255;
            let parent = es.styles[st].parent;
            if p != X_COLOR { cur = s_color_own(es, st); } else if parent >= 0 { cur = s_color_own(es, parent); }
            if p == X_COLOR && !has_word(es, v.s, "light-dark") && !has_word(es, v.s, "LIGHT-DARK") {
                // A script is told the color space that a mix was made in.
                let named = color_told(es, v.s, cur);
                if named >= 0 { es.cvals[es.styles[st].values + p].s = named as i32; continue; }
            }
            let c = col_text(es, v.s, cur, st);
            es.cvals[es.styles[st].values + p] = CVal { k: CV_COLOR as u8, s: c as! i32 };
            continue;
        }
        if p == X_FILL || p == X_STROKE || p == X_BOX_SHADOW || p == X_TEXT_SHADOW {
            let v = es.cvals[es.styles[st].values + p];
            if v.k != CV_STR && v.k != CV_KW { continue; }
            if v.k == CV_KW && (v.s == W_NONE || v.s == W_CURRENTCOLOR || v.s == W_TRANSPARENT) { continue; }
            let cur = s_color_own(es, st);
            let res = col_resolve_str(es, st, v.s, cur, p == X_FILL || p == X_STROKE);
            if res >= 0 { es.cvals[es.styles[st].values + p] = CVal { k: CV_STR as u8, s: res as i32 }; }
        }
    }
}
