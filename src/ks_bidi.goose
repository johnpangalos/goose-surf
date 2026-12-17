// Bidirectional text: levels for an inline formatting context's characters
// (UAX #9), and the order of a line's items on the page.
import ks_layout;

const BT_L: i64 = 0; const BT_R: i64 = 1; const BT_AL: i64 = 2; const BT_EN: i64 = 3; const BT_ES: i64 = 4;
const BT_ET: i64 = 5; const BT_AN: i64 = 6; const BT_CS: i64 = 7; const BT_NSM: i64 = 8; const BT_BN: i64 = 9;
const BT_B: i64 = 10; const BT_S: i64 = 11; const BT_WS: i64 = 12; const BT_ON: i64 = 13; const BT_LRE: i64 = 14;
const BT_RLE: i64 = 15; const BT_LRO: i64 = 16; const BT_RLO: i64 = 17; const BT_PDF: i64 = 18; const BT_LRI: i64 = 19;
const BT_RLI: i64 = 20; const BT_FSI: i64 = 21; const BT_PDI: i64 = 22;
const U_LRE: i64 = 0x202A; const U_RLE: i64 = 0x202B; const U_PDF: i64 = 0x202C; const U_LRO: i64 = 0x202D; const U_RLO: i64 = 0x202E;
const U_LRI: i64 = 0x2066; const U_RLI: i64 = 0x2067; const U_FSI: i64 = 0x2068; const U_PDI: i64 = 0x2069;

// Where each run of characters of one class begins: code * 32 + class.
const BIDI_CLASSES: i64[1035] = [9, 299, 330, 363, 396, 426, 457, 906, 1003, 1036, 1069, 1125, 1229, 1380, 1415, 1444, 1479, 1539, 1863, 1901, 2080, 2925, 3104, 3949, 4073, 4266, 4297, 5127, 5165, 5189, 5325, 5440, 5485, 5545, 5581, 5637, 5699, 5773, 5792, 5837, 5923, 5952, 5997, 6144, 6893, 6912, 7917, 7936, 22317, 22368, 22605, 23040, 23117, 23552, 23725, 24000, 24045, 24584, 28160, 28301, 28352, 28621, 28640, 28813, 28864, 28909, 28928, 32461, 32480, 36968, 37184, 45389, 45541, 45569, 45608, 47041, 47080, 47105, 47144, 47201, 47240, 47297, 47336, 47361, 49158, 49357, 49410, 49445, 49506, 49543, 49570, 49613, 49672, 50018, 51560, 52230, 52549, 52582, 52642, 52744, 52770, 56008, 56230, 56269, 56296, 56482, 56552, 56621, 56648, 56770, 56835, 57154, 57896, 57922, 58888, 59746, 62664, 63010, 63489, 64872, 65153, 65229, 65345, 65448, 65473, 66248, 66369, 66408, 66689, 66728, 66817, 66856, 67009, 68392, 68481, 68610, 70150, 70210, 70376, 70658, 72008, 72774, 72808, 73824, 75592, 75616, 75656, 75680, 75816, 76064, 76200, 76224, 76328, 76544, 76872, 76928, 77864, 77888, 79752, 79776, 79912, 80096, 80296, 80320, 80968, 81088, 81477, 81536, 81765, 81792, 81864, 82016, 83848, 83904, 84008, 84768, 85512, 85568, 85672, 85696, 86056, 86112, 87944, 87968, 88104, 88352, 88488, 88576, 89160, 89280, 89637, 89888, 89928, 90176, 92040, 92064, 92136, 92160, 92200, 92384, 92584, 92896, 93256, 93376, 94280, 94304, 96264, 96288, 96680, 96768, 97901, 98085, 98125, 98312, 98336, 98440, 98464, 100232, 100256, 100296, 100384, 100552, 101120, 101448, 101568, 102157, 102368, 102440, 102464, 104328, 104352, 104840, 105120, 105544, 105664, 106504, 106560, 108392, 108448, 108584, 108736, 108968, 108992, 109640, 109760, 110632, 110656, 112968, 113120, 113224, 113408, 116264, 116288, 116360, 116709, 116736, 116968, 117216, 120360, 120384, 120456, 120736, 121096, 121344, 123656, 123712, 124584, 124608, 124648, 124672, 124712, 124749, 124864, 126504, 126944, 126984, 127136, 127176, 127232, 127400, 128960, 129224, 129248, 132520, 132640, 132680, 132864, 132904, 132960, 133032, 133088, 133896, 133952, 134088, 134176, 134696, 134816, 135240, 135264, 135336, 135392, 135592, 135616, 136104, 136128, 158632, 158720, 160269, 160768, 163853, 163872, 184332, 184352, 185197, 185344, 189000, 189088, 190024, 190080, 191048, 191488, 192072, 192512, 194184, 194240, 194280, 194496, 194760, 194784, 194856, 195200, 195429, 195456, 195496, 195584, 196109, 196968, 197065, 197096, 197120, 200872, 200928, 202024, 202048, 205832, 205920, 206056, 206112, 206408, 206432, 206632, 206861, 207040, 211917, 212992, 213736, 213792, 213864, 213952, 215752, 215776, 215816, 216096, 216136, 216160, 216232, 216480, 216680, 217088, 218632, 221312, 222856, 222880, 222920, 223072, 223112, 223136, 223304, 223328, 224616, 224896, 225288, 225344, 226376, 226496, 226568, 226624, 226664, 226752, 228552, 228576, 228616, 228672, 228776, 228800, 228840, 228928, 230792, 231040, 231112, 231264, 236040, 236128, 236168, 236576, 236616, 236832, 236968, 236992, 237192, 237216, 237320, 237376, 243720, 245760, 260013, 260032, 260077, 260160, 260525, 260608, 261037, 261120, 261549, 261696, 262061, 262156, 262505, 262592, 262625, 262669, 263436, 263466, 263502, 263535, 263570, 263600, 263633, 263655, 263685, 263853, 264327, 264365, 265196, 265225, 265427, 265460, 265493, 265526, 265545, 265731, 265760, 265859, 266052, 266125, 266208, 266243, 266564, 266637, 266752, 267269, 268808, 270349, 270400, 270445, 270560, 270605, 270656, 270989, 271008, 271053, 271136, 271309, 271488, 271533, 271552, 271597, 271616, 271661, 271680, 271813, 271840, 272205, 272256, 272397, 272544, 272717, 272832, 272909, 273408, 274733, 279108, 279141, 279181, 288448, 290669, 291488, 291533, 299267, 299904, 302413, 316800, 316845, 327680, 335885, 360448, 367789, 367968, 368104, 368192, 368429, 368640, 372712, 372736, 375816, 376845, 393228, 393261, 393376, 393485, 394272, 394568, 394688, 394765, 394784, 394957, 395008, 395181, 395296, 398120, 398189, 398240, 398349, 398368, 401261, 401280, 407565, 409088, 410541, 410624, 412173, 412672, 413581, 413664, 415277, 415744, 416141, 416256, 421613, 421728, 424909, 424960, 425965, 425984, 636941, 638976, 1348109, 1350144, 1360301, 1360384, 1363432, 1363565, 1363592, 1363917, 1363968, 1364936, 1364992, 1367560, 1367616, 1368077, 1369152, 1372429, 1372448, 1376328, 1376352, 1376456, 1376480, 1376616, 1376640, 1377448, 1377504, 1377549, 1377672, 1377792, 1378053, 1378304, 1379981, 1380352, 1382536, 1382848, 1383432, 1384000, 1384424, 1384448, 1385672, 1385920, 1386728, 1387072, 1388552, 1388640, 1390184, 1390208, 1390280, 1390400, 1390472, 1390528, 1391784, 1391808, 1393960, 1394144, 1394216, 1394272, 1394344, 1394688, 1394792, 1394816, 1395080, 1395104, 1396616, 1396640, 1398280, 1398304, 1398344, 1398432, 1398504, 1398560, 1398728, 1398784, 1398824, 1398848, 1400200, 1400256, 1400520, 1400864, 1404237, 1404416, 1408168, 1408192, 1408264, 1408288, 1408424, 1408512, 2057121, 2057160, 2057185, 2057508, 2057537, 2058754, 2074573, 2075138, 2079213, 2080258, 2080685, 2080776, 2081293, 2081800, 2082317, 2083335, 2083373, 2083399, 2083469, 2083495, 2083533, 2083813, 2083853, 2083908, 2083981, 2084133, 2084205, 2084354, 2088937, 2089005, 2089061, 2089165, 2089316, 2089351, 2089380, 2089415, 2089475, 2089799, 2089837, 2090016, 2090861, 2091040, 2091885, 2092224, 2096133, 2096205, 2096293, 2096397, 2097152, 2105389, 2105408, 2107405, 2109856, 2109965, 2112000, 2113448, 2117632, 2120712, 2120739, 2121728, 2125512, 2125824, 2162689, 2171885, 2171905, 2179112, 2179201, 2179240, 2179297, 2179464, 2179585, 2180872, 2180961, 2181096, 2181121, 2186408, 2186465, 2189101, 2189313, 2203650, 2204808, 2204930, 2205190, 2205506, 2205702, 2206017, 2207016, 2207181, 2207201, 2214918, 2215905, 2217320, 2217377, 2217986, 2219912, 2220033, 2221570, 2222280, 2222626, 2223617, 2224200, 2224321, 2228224, 2228264, 2228288, 2230024, 2230496, 2230861, 2231488, 2231816, 2231840, 2231912, 2231968, 2232296, 2232384, 2233960, 2234080, 2234152, 2234208, 2234440, 2234784, 2236424, 2236512, 2237672, 2237824, 2237864, 2238144, 2240104, 2240128, 2240520, 2240576, 2242248, 2242528, 2242856, 2242976, 2243048, 2243072, 2246120, 2246208, 2246280, 2246304, 2246344, 2246400, 2246600, 2246624, 2246696, 2248704, 2251752, 2251776, 2251880, 2252288, 2252808, 2252864, 2254696, 2254752, 2254856, 2254880, 2256072, 2256896, 2258792, 2259008, 2259400, 2259424, 2259464, 2259488, 2259528, 2259552, 2260008, 2260992, 2262792, 2263040, 2263112, 2263200, 2263240, 2263264, 2264008, 2264032, 2266728, 2266912, 2266952, 2266976, 2267112, 2267168, 2267208, 2267264, 2274888, 2275072, 2275208, 2275264, 2275304, 2275360, 2276232, 2277376, 2279016, 2279264, 2279336, 2279360, 2279400, 2279456, 2280461, 2281472, 2282856, 2282880, 2282920, 2282944, 2283016, 2283200, 2283240, 2283264, 2286504, 2286528, 2286568, 2286592, 2286664, 2286784, 2286824, 2287104, 2295272, 2295552, 2295592, 2295648, 2303848, 2303904, 2303944, 2303968, 2304104, 2304128, 2308744, 2308992, 2309128, 2309152, 2310184, 2310368, 2310440, 2310496, 2311784, 2311968, 2312040, 2312160, 2312424, 2312704, 2312744, 2312928, 2313000, 2313088, 2314568, 2314976, 2315016, 2315072, 2328072, 2328512, 2331208, 2331936, 2331976, 2332192, 2332232, 2332288, 2332328, 2334720, 2336296, 2336960, 2337000, 2337280, 2339336, 2339424, 2339496, 2339520, 2339560, 2339584, 2350696, 2350752, 2351112, 2351168, 2352840, 2353088, 2353160, 2353184, 2353224, 2353248, 2353992, 2356736, 2357933, 2358181, 2358317, 2359264, 2525192, 2525216, 2525416, 2526208, 2892744, 2893120, 2893224, 2893312, 2973192, 2973344, 2975240, 2975456, 3009000, 3009024, 3011048, 3011168, 3013709, 3013728, 3013768, 3014144, 3642280, 3642336, 3642377, 3768333, 3775168, 3776003, 3776525, 3792904, 3795456, 3812584, 3812672, 3812969, 3813224, 3813472, 3813544, 3813760, 3814728, 3814848, 3816749, 3819592, 3819693, 3823616, 3825677, 3828736, 3856429, 3856448, 3857261, 3857280, 3858285, 3858304, 3859117, 3859136, 3860141, 3860160, 3860973, 3860992, 3861997, 3862016, 3862829, 3862848, 3863853, 3863872, 3864685, 3864704, 3865027, 3866624, 3883016, 3884768, 3884904, 3886496, 3886760, 3886784, 3887240, 3887264, 3887976, 3923968, 3932168, 3933696, 3936744, 3940352, 3941896, 3942112, 3954120, 3954688, 3956104, 3956224, 3956709, 3971584, 3972488, 3972608, 3980744, 3980800, 3997697, 4004360, 4004577, 4008072, 4008289, 4034050, 4036609, 4038658, 4041217, 4046850, 4054541, 4054594, 4055041, 4063245, 4194304, 29360137];
const BIDI_MIRRORS: i64[218] = [0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0xab, 0xbb, 0xf3a, 0xf3b, 0xf3c, 0xf3d, 0x169b, 0x169c, 0x2039, 0x203a, 0x2045, 0x2046, 0x207d, 0x207e, 0x208d, 0x208e, 0x2208, 0x220b, 0x2209, 0x220c, 0x220a, 0x220d, 0x223c, 0x223d, 0x2243, 0x22cd, 0x2264, 0x2265, 0x2266, 0x2267, 0x2268, 0x2269, 0x226a, 0x226b, 0x226e, 0x226f, 0x2270, 0x2271, 0x2272, 0x2273, 0x2274, 0x2275, 0x2276, 0x2277, 0x2278, 0x2279, 0x227a, 0x227b, 0x227c, 0x227d, 0x227e, 0x227f, 0x2280, 0x2281, 0x2282, 0x2283, 0x2284, 0x2285, 0x2286, 0x2287, 0x2288, 0x2289, 0x228a, 0x228b, 0x228f, 0x2290, 0x2291, 0x2292, 0x22a2, 0x22a3, 0x22b0, 0x22b1, 0x22b2, 0x22b3, 0x22b4, 0x22b5, 0x22c9, 0x22ca, 0x22cb, 0x22cc, 0x22d0, 0x22d1, 0x22d6, 0x22d7, 0x22d8, 0x22d9, 0x22da, 0x22db, 0x22dc, 0x22dd, 0x22de, 0x22df, 0x22e0, 0x22e1, 0x22e2, 0x22e3, 0x22e4, 0x22e5, 0x22e6, 0x22e7, 0x22e8, 0x22e9, 0x22ea, 0x22eb, 0x22ec, 0x22ed, 0x22f0, 0x22f1, 0x2308, 0x2309, 0x230a, 0x230b, 0x2329, 0x232a, 0x2768, 0x2769, 0x276a, 0x276b, 0x276c, 0x276d, 0x276e, 0x276f, 0x2770, 0x2771, 0x2772, 0x2773, 0x2774, 0x2775, 0x27c5, 0x27c6, 0x27e6, 0x27e7, 0x27e8, 0x27e9, 0x27ea, 0x27eb, 0x27ec, 0x27ed, 0x27ee, 0x27ef, 0x2983, 0x2984, 0x2985, 0x2986, 0x2987, 0x2988, 0x2989, 0x298a, 0x298b, 0x298c, 0x298d, 0x2990, 0x298f, 0x298e, 0x2991, 0x2992, 0x2993, 0x2994, 0x2995, 0x2996, 0x2997, 0x2998, 0x29fc, 0x29fd, 0x2e22, 0x2e23, 0x2e24, 0x2e25, 0x2e26, 0x2e27, 0x2e28, 0x2e29, 0x3008, 0x3009, 0x300a, 0x300b, 0x300c, 0x300d, 0x300e, 0x300f, 0x3010, 0x3011, 0x3014, 0x3015, 0x3016, 0x3017, 0x3018, 0x3019, 0x301a, 0x301b, 0xfe59, 0xfe5a, 0xfe5b, 0xfe5c, 0xfe5d, 0xfe5e, 0xfe64, 0xfe65, 0xff08, 0xff09, 0xff1c, 0xff1e, 0xff3b, 0xff3d, 0xff5b, 0xff5d, 0xff5f, 0xff60, 0xff62, 0xff63];

fn bidi_class(c: i64) -> i64 {
    var a: i64 = 0;
    var z: i64 = BIDI_CLASSES.len;
    while z - a > 1 {
        let m = (a + z) / 2;
        if BIDI_CLASSES[m] <= c * 32 + 31 { a = m; } else { z = m; }
    }
    return BIDI_CLASSES[a] & 31;
}
fn bidi_mirror(c: i64) -> i64 {
    for i in BIDI_MIRRORS.len { if BIDI_MIRRORS[i] == c { return BIDI_MIRRORS[i ^ 1]; } }
    return c;
}
// The bracket that closes c, or -1; a closing one has itself.
fn bidi_closes(c: i64) -> i64 {
    if c != 0x28 && c != 0x5B && c != 0x7B && (c < 0xF3A || c > 0x169C) && (c < 0x2045 || c > 0x208E) && (c < 0x2308 || c > 0x232A) && (c < 0x2768 || c > 0x2775) && (c < 0x27C5 || c > 0x2998) && (c < 0x29FC || c > 0x301B) && (c < 0xFE59 || c > 0xFF63) { return -1; }
    if c == 0xFE64 || c == 0xFE65 || c == 0xFF1C || c == 0xFF1E { return -1; }
    for i in BIDI_MIRRORS.len { if BIDI_MIRRORS[i] == c { if i % 2 == 0 { return BIDI_MIRRORS[i + 1]; } return -1; } }
    return -1;
}
// Is there anything in a unit that goes right to left, or controls what does?
fn unit_is_bidi(c: i64) -> bool {
    if c < 0x590 { return false; }
    return c <= 0x8FF || (c >= 0x200F && c <= 0x202E) || (c >= 0x2066 && c <= 0x2069) || (c >= 0xFB1D && c <= 0xFDFF) || (c >= 0xFE70 && c <= 0xFEFC) || c == 0xD802 || c == 0xD803 || c == 0xD83A || c == 0xD83B;
}
fn unit_class(es: const Es&, at: i64) -> i64 {
    var c = es.ltext[at] as i64;
    if c >= 0xD800 && c < 0xDC00 && at + 1 < es.ltext.len { c = ((c - 0xD800) << 10) + (es.ltext[at + 1] as i64) - 0xDC00 + 0x10000; }
    else if c >= 0xDC00 && c < 0xE000 && at > 0 { c = (((es.ltext[at - 1] as i64) - 0xD800) << 10) + c - 0xDC00 + 0x10000; }
    return bidi_class(c);
}
// The direction of the first strong character of units lo..hi: 1 right to
// left, 0 left to right, -1 neither.
fn units_dir(es: const Es&, lo: i64, hi: i64) -> i64 {
    var i = lo;
    while i < hi {
        var c = es.units[i] as i64;
        if c >= 0xD800 && c < 0xDC00 && i + 1 < hi { c = ((c - 0xD800) << 10) + (es.units[i + 1] as i64) - 0xDC00 + 0x10000; i += 1; }
        let t = bidi_class(c);
        if t == BT_L { return 0; }
        if t == BT_R || t == BT_AL { return 1; }
        i += 1;
    }
    return -1;
}

// ---------------------------------------------------------------- paragraphs
fn bidi_style(es: const Es&, b: i64) -> i64 {
    let st = es.boxes[b].st;
    if es.boxes[b].anon && lb_mst(es, es.boxes[b]) >= 0 { return W_ISOLATE; }
    if st < 0 || es.boxes[b].anon { return W_NORMAL; }
    return s_kw(es, st, X_UNICODE_BIDI);
}
// Give es.items[mark..] levels, splitting words where they change. False when
// everything goes left to right.
fn bidi_items(es: Es&, b: i64, mark: i64) -> bool {
    let end = es.items.len;
    var r = b;
    while es.boxes[r].anon && es.boxes[r].parent >= 0 { r = es.boxes[r].parent; }
    let ub = bidi_style(es, r);
    let rtl = is_rtl(es, b);
    let plain = ub == W_PLAINTEXT;
    let need = il_has_bidi || rtl || ub == W_BIDI_OVERRIDE || ub == W_ISOLATE_OVERRIDE;
    if !need { return false; }
    es.bd_out.clear();
    es.bd_open.clear();
    var over: i64 = -1;
    if ub == W_BIDI_OVERRIDE || ub == W_ISOLATE_OVERRIDE { over = css_yes(rtl); }
    var p = mark;
    while p < end {
        var e = p;
        while e < end && es.items[e].k != IT_BR { e += 1; }
        if e < end { e += 1; }
        bidi_para(es, p, e, css_yes(rtl), plain, over);
        p = e;
    }
    es.items.resize(mark);
    for j in es.bd_out.len { let it = es.bd_out[j]; es.items.push(it); }
    return true;
}
fn bidi_add(es: Es&, c: i64, t: i64, item: i64) { es.bd_c.push(c); es.bd_t.push(t); es.bd_w.push(t); es.bd_l.push(0); es.bd_m.push(-1); es.bd_i.push(item); }
fn bidi_ctl(es: Es&, c: i64) { let t = bidi_class(c); bidi_add(es, c, t, -1); }
fn bidi_edge(es: Es&, c: i64, j: i64) { let t = bidi_class(c); bidi_add(es, c, t, j); }
fn bidi_isolates(ub: i64) -> bool { return ub == W_PLAINTEXT || ub == W_ISOLATE || ub == W_ISOLATE_OVERRIDE || ub == W_WEBKIT_ISOLATE; }
// What an inline box's direction adds around its contents.
fn bidi_enter(es: Es&, b: i64, j: i64) {
    let ub = bidi_style(es, b);
    if ub == W_NORMAL { return; }
    let rtl = is_rtl(es, b);
    if ub == W_PLAINTEXT { bidi_edge(es, U_FSI, j); return; }
    if ub == W_ISOLATE || ub == W_ISOLATE_OVERRIDE || ub == W_WEBKIT_ISOLATE { if rtl { bidi_edge(es, U_RLI, j); } else { bidi_edge(es, U_LRI, j); } }
    if ub == W_EMBED { if rtl { bidi_ctl(es, U_RLE); } else { bidi_ctl(es, U_LRE); } }
    if ub == W_BIDI_OVERRIDE || ub == W_ISOLATE_OVERRIDE { if rtl { bidi_ctl(es, U_RLO); } else { bidi_ctl(es, U_LRO); } }
}
fn bidi_leave(es: Es&, b: i64, j: i64) {
    let ub = bidi_style(es, b);
    if ub == W_EMBED || ub == W_BIDI_OVERRIDE || ub == W_ISOLATE_OVERRIDE { bidi_ctl(es, U_PDF); }
    if bidi_isolates(ub) { bidi_edge(es, U_PDI, j); }
}
// A positioned inline has no advance, but its position between runs
// is resolved like a neutral object in the surrounding text.
fn abs_placeholder(es: const Es&, it: LItem) -> bool {
    return it.k == IT_ABS && es.styles[es.boxes[it.box].st].was_inline;
}
// Items p..e are one paragraph.
fn bidi_para(es: Es&, p: i64, e: i64, rtl: i64, plain: bool, over: i64) {
    es.bd_c.clear(); es.bd_t.clear(); es.bd_w.clear(); es.bd_l.clear(); es.bd_m.clear(); es.bd_i.clear();
    if over == 1 { bidi_ctl(es, U_RLO); } else if over == 0 { bidi_ctl(es, U_LRO); }
    for j in es.bd_open.len { let o = es.bd_open[j]; bidi_enter(es, o, -1); }
    for j in p..e {
        let it = es.items[j];
        if it.k == IT_WORD || it.k == IT_SPACE { for q in it.s..it.s + it.n { let t = unit_class(es, q); bidi_add(es, es.ltext[q] as i64, t, j); } }
        else if it.k == IT_ATOM || it.k == IT_ABS { bidi_add(es, 0xFFFC, BT_ON, j); }
        else if it.k == IT_OPEN { es.bd_open.push(it.box); bidi_enter(es, it.box, j); }
        else if it.k == IT_CLOSE {
            if es.bd_open.len > 0 { es.bd_open.resize(es.bd_open.len - 1); }
            bidi_leave(es, it.box, j);
        }
    }
    bidi_match(es);
    var pl = rtl;
    if plain { let d = bidi_first(es, 0, es.bd_t.len); if d >= 0 { pl = d; } else { pl = 0; } }
    bidi_levels(es, pl);
    // Tabs separate runs even inside a directional override. Reset the
    // level of the separator and its preceding spaces before reordering.
    for j in es.bd_i.len {
        let item = es.bd_i[j];
        if item >= 0 && es.items[item].tab > 0.0 {
            es.bd_l[j] = pl;
            var k = j;
            while k > 0 && es.bd_t[k-1] == BT_WS { k -= 1; es.bd_l[k] = pl; }
        }
    }
    // hand the levels out
    var at: i64 = 0;
    var lv = pl;
    for j in p..e {
        let it = es.items[j];
        if it.k != IT_WORD && it.k != IT_SPACE && it.k != IT_ATOM && it.k != IT_ABS {
            var q = it;
            q.lv = lv;
            if it.k == IT_BR { q.lv = pl; }
            if (it.k == IT_OPEN || it.k == IT_CLOSE) && bidi_isolates(bidi_style(es, it.box)) {
                // a mark between what's inside and what's around it
                while at < es.bd_i.len && es.bd_i[at] != j { at += 1; }
                if at < es.bd_i.len { lv = es.bd_l[at]; q.lv = lv; q.rev = true; }
            }
            q.pl = pl;
            es.bd_out.push(q);
            continue;
        }
        while at < es.bd_i.len && es.bd_i[at] != j { at += 1; }
        if it.k == IT_ATOM || it.n <= 1 {
            lv = es.bd_l[at];
            bidi_piece(es, it, at, 0, it.n, lv, pl);
            continue;
        }
        var k: i64 = 0;
        while k < it.n {
            var z = k + 1;
            while z < it.n && es.bd_l[at + z] == es.bd_l[at + k] { z += 1; }
            lv = es.bd_l[at + k];
            bidi_piece(es, it, at + k, k, z - k, lv, pl);
            k = z;
        }
    }
}
// Units k..k+n of a word as an item of its own, the way they're drawn.
fn bidi_piece(es: Es&, it: LItem, at: i64, k: i64, n: i64, lv: i64, pl: i64) {
    var q = it;
    q.lv = lv;
    q.pl = pl;
    // Keep an interword space in the same selection run as its words.
    if it.k == IT_SPACE { q.rev = lv % 2 == 1; }
    if it.k == IT_WORD {
        q.s = it.s + k;
        if n != it.n {
            q.n = n;
            q.d0 = it.d0 + k;
            q.dn = n;
            if k + n < it.n { q.brk = false; }
            let st = es.boxes[it.box].st;
            let face = style_face(es, st);
            q.w = text_width(es, face, s_fs(es, st), s_len(es, st, X_LETTER_SPACING, 0.0), q.s, n);
        }
        if lv % 2 == 1 {
            q.rev = true;
            let to = es.ltext.len;
            var z = n;
            while z > 0 {
                // a character and the marks on it stay in their order
                var a = z - 1;
                while a > 0 && (es.bd_t[at + a] == BT_NSM || (es.ltext[q.s + a] as i64 >= 0xDC00 && es.ltext[q.s + a] as i64 < 0xE000)) { a -= 1; }
                for x in a..z { var c = es.ltext[q.s + x] as i64; if z - a == 1 { c = bidi_mirror(c); } es.ltext.push(c as u16); }
                z = a;
            }
            q.s = to;
            if n > 1 { let st = es.boxes[it.box].st; let face = style_face(es, st); q.w = text_width(es, face, s_fs(es, st), s_len(es, st, X_LETTER_SPACING, 0.0), to, n); }
        }
    }
    es.bd_out.push(q);
}

// ------------------------------------------------------------------- levels
// es.bd_c, t, w: the characters, their classes and what those turn into; l
// the levels; m what an isolate's start ends at and, for its end, starts at.
fn bidi_match(es: Es&) {
    es.bd_s.clear();
    for i in es.bd_t.len {
        let t = es.bd_t[i];
        if t == BT_LRI || t == BT_RLI || t == BT_FSI { es.bd_s.push(i); }
        else if t == BT_PDI && es.bd_s.len > 0 {
            let o = es.bd_s[es.bd_s.len - 1];
            es.bd_s.resize(es.bd_s.len - 1);
            es.bd_m[o] = i;
            es.bd_m[i] = o;
        }
        else if t == BT_B { es.bd_s.clear(); }
    }
}
fn bidi_first(es: const Es&, lo: i64, hi: i64) -> i64 {
    var i = lo;
    while i < hi {
        let t = es.bd_t[i];
        if t == BT_L { return 0; }
        if t == BT_R || t == BT_AL { return 1; }
        if t == BT_LRI || t == BT_RLI || t == BT_FSI { if es.bd_m[i] < 0 { return -1; } i = es.bd_m[i]; }
        i += 1;
    }
    return -1;
}
fn bidi_levels(es: Es&, para: i64) {
    let n = es.bd_t.len;
    // the explicit ones, with a stack of level, override and whether isolate
    es.bd_k.clear();
    es.bd_k.push(para); es.bd_k.push(-1); es.bd_k.push(0);
    var over_iso: i64 = 0;
    var over_emb: i64 = 0;
    var isos: i64 = 0;
    for i in n {
        let t = es.bd_t[i];
        let top = es.bd_k.len - 3;
        let lv = es.bd_k[top];
        let ov = es.bd_k[top + 1];
        if t == BT_LRE || t == BT_RLE || t == BT_LRO || t == BT_RLO {
            es.bd_l[i] = lv;
            es.bd_w[i] = BT_BN;
            var up = (lv + 1) / 2 * 2 + 1;
            if t == BT_LRE || t == BT_LRO { up = (lv + 2) / 2 * 2; }
            if up <= 125 && over_iso == 0 && over_emb == 0 {
                es.bd_k.push(up);
                if t == BT_RLO { es.bd_k.push(BT_R); } else if t == BT_LRO { es.bd_k.push(BT_L); } else { es.bd_k.push(-1); }
                es.bd_k.push(0);
            }
            else if over_iso == 0 { over_emb += 1; }
        }
        else if t == BT_LRI || t == BT_RLI || t == BT_FSI {
            es.bd_l[i] = lv;
            if ov >= 0 { es.bd_w[i] = ov; }
            var right = t == BT_RLI;
            if t == BT_FSI { var to = es.bd_m[i]; if to < 0 { to = n; } right = bidi_first(es, i + 1, to) == 1; }
            var up = (lv + 2) / 2 * 2;
            if right { up = (lv + 1) / 2 * 2 + 1; }
            if up <= 125 && over_iso == 0 && over_emb == 0 { isos += 1; es.bd_k.push(up); es.bd_k.push(-1); es.bd_k.push(1); }
            else { over_iso += 1; }
        }
        else if t == BT_PDI {
            if over_iso > 0 { over_iso -= 1; }
            else if isos > 0 {
                over_emb = 0;
                while es.bd_k[es.bd_k.len - 1] == 0 { es.bd_k.resize(es.bd_k.len - 3); }
                es.bd_k.resize(es.bd_k.len - 3);
                isos -= 1;
            }
            let t2 = es.bd_k.len - 3;
            es.bd_l[i] = es.bd_k[t2];
            if es.bd_k[t2 + 1] >= 0 { es.bd_w[i] = es.bd_k[t2 + 1]; }
        }
        else if t == BT_PDF {
            if over_iso == 0 {
                if over_emb > 0 { over_emb -= 1; }
                else if es.bd_k[top + 2] == 0 && es.bd_k.len > 3 { es.bd_k.resize(top); }
            }
            es.bd_l[i] = es.bd_k[es.bd_k.len - 3];
            es.bd_w[i] = BT_BN;
        }
        else if t == BT_B { es.bd_l[i] = para; }
        else { es.bd_l[i] = lv; if ov >= 0 && t != BT_BN { es.bd_w[i] = ov; } }
    }
    // each isolating run sequence by itself; they're told by the levels above
    es.bd_x.clear();
    for i in n { let l = es.bd_l[i]; es.bd_x.push(l); }
    var prev = para;
    var started = false;
    for i in n {
        if es.bd_w[i] == BT_BN { continue; }
        let lv = es.bd_x[i];
        let starts = !started || lv != prev;
        started = true;
        if starts && !(es.bd_t[i] == BT_PDI && es.bd_m[i] >= 0) { bidi_sequence(es, i, prev, para); }
        prev = lv;
    }
    // what was removed goes with what is before it
    var last = para;
    for i in n { if es.bd_w[i] == BT_BN { es.bd_l[i] = last; } else { last = es.bd_l[i]; } }
}
fn bidi_sequence(es: Es&, first: i64, before: i64, para: i64) {
    let n = es.bd_t.len;
    let lv = es.bd_x[first];
    es.bd_s.clear();
    var i = first;
    var tail: i64 = -1;
    while true {
        while i < n && (es.bd_w[i] == BT_BN || es.bd_x[i] == lv) {
            if es.bd_w[i] != BT_BN { es.bd_s.push(i); tail = i; }
            i += 1;
        }
        let t = es.bd_t[tail];
        if (t == BT_LRI || t == BT_RLI || t == BT_FSI) && es.bd_m[tail] > tail && es.bd_x[es.bd_m[tail]] == lv { i = es.bd_m[tail]; continue; }
        break;
    }
    var after = para;
    let tt = es.bd_t[tail];
    if !(tt == BT_LRI || tt == BT_RLI || tt == BT_FSI) {
        var j = tail + 1;
        while j < n && es.bd_w[j] == BT_BN { j += 1; }
        if j < n { after = es.bd_x[j]; }
    }
    let sos = max(lv, before) & 1;
    let eos = max(lv, after) & 1;
    bidi_weak(es, sos);
    bidi_brackets(es, sos, lv & 1);
    bidi_neutral(es, sos, eos, lv & 1);
    for j in es.bd_s.len {
        let q = es.bd_s[j];
        let t = es.bd_w[q];
        if lv % 2 == 0 { if t == BT_R { es.bd_l[q] = lv + 1; } else if t == BT_AN || t == BT_EN { es.bd_l[q] = lv + 2; } }
        else if t != BT_R { es.bd_l[q] = lv + 1; }
    }
}
fn bidi_weak(es: Es&, sos: i64) {
    let n = es.bd_s.len;
    var prev = sos;
    var strong = sos;
    for j in n {
        let q = es.bd_s[j];
        var t = es.bd_w[q];
        if t == BT_NSM { t = prev; if t == BT_LRI || t == BT_RLI || t == BT_FSI || t == BT_PDI { t = BT_ON; } }
        prev = t;
        if t == BT_L || t == BT_R || t == BT_AL { strong = t; }
        if t == BT_EN && strong == BT_AL { t = BT_AN; }
        es.bd_w[q] = t;
    }
    for j in n { if es.bd_w[es.bd_s[j]] == BT_AL { let q = es.bd_s[j]; es.bd_w[q] = BT_R; } }
    var j: i64 = 1;
    while j + 1 < n {
        let t = es.bd_w[es.bd_s[j]];
        let l = es.bd_w[es.bd_s[j - 1]];
        let r = es.bd_w[es.bd_s[j + 1]];
        if l == r && (t == BT_ES && l == BT_EN || t == BT_CS && (l == BT_EN || l == BT_AN)) { let q = es.bd_s[j]; es.bd_w[q] = l; }
        j += 1;
    }
    j = 0;
    while j < n {
        if es.bd_w[es.bd_s[j]] != BT_ET { j += 1; continue; }
        var e = j;
        while e < n && es.bd_w[es.bd_s[e]] == BT_ET { e += 1; }
        let near = j > 0 && es.bd_w[es.bd_s[j - 1]] == BT_EN || e < n && es.bd_w[es.bd_s[e]] == BT_EN;
        if near { for k in j..e { let q = es.bd_s[k]; es.bd_w[q] = BT_EN; } }
        j = e;
    }
    strong = sos;
    for k in n {
        let q = es.bd_s[k];
        let t = es.bd_w[q];
        if t == BT_ES || t == BT_ET || t == BT_CS { es.bd_w[q] = BT_ON; }
        else if t == BT_L || t == BT_R { strong = t; }
        else if t == BT_EN && strong == BT_L { es.bd_w[q] = BT_L; }
    }
}
fn bidi_strong(t: i64) -> i64 { if t == BT_L { return BT_L; } if t == BT_R || t == BT_EN || t == BT_AN { return BT_R; } return -1; }
// Paired brackets: the direction of what is in them, or before them.
fn bidi_brackets(es: Es&, sos: i64, e: i64) {
    let n = es.bd_s.len;
    es.bd_k.clear();    // open ones: what closes it, and where it is
    es.bd_p.clear();    // pairs
    for j in n {
        let q = es.bd_s[j];
        if es.bd_w[q] != BT_ON { continue; }
        let c = es.bd_c[q];
        let z = bidi_closes(c);
        if z >= 0 { if es.bd_k.len >= 126 { break; } es.bd_k.push(z); es.bd_k.push(j); continue; }
        var k = es.bd_k.len - 2;
        while k >= 0 {
            if es.bd_k[k] == c { let o = es.bd_k[k + 1]; es.bd_p.push(o * 0x100000 + j); es.bd_k.resize(k); break; }
            k -= 2;
        }
    }
    // in the order they open
    for a in es.bd_p.len { var b = a; while b > 0 && es.bd_p[b - 1] > es.bd_p[b] { let x = es.bd_p[b]; let y = es.bd_p[b - 1]; es.bd_p[b - 1] = x; es.bd_p[b] = y; b -= 1; } }
    for a in es.bd_p.len {
        let o = es.bd_p[a] / 0x100000;
        let z = es.bd_p[a] % 0x100000;
        var same = false;
        var other = false;
        for k in o + 1..z { let s = bidi_strong(es.bd_w[es.bd_s[k]]); if s == e { same = true; break; } if s >= 0 { other = true; } }
        var to: i64 = -1;
        if same { to = e; }
        else if other {
            to = e;
            var before = sos;
            var k = o - 1;
            while k >= 0 { let s = bidi_strong(es.bd_w[es.bd_s[k]]); if s >= 0 { before = s; break; } k -= 1; }
            if before != e { to = 1 - e; }
        }
        if to < 0 { continue; }
        bidi_bracket(es, o, to);
        bidi_bracket(es, z, to);
    }
}
fn bidi_bracket(es: Es&, at: i64, to: i64) {
    let q = es.bd_s[at];
    es.bd_w[q] = to;
    var k = at + 1;
    while k < es.bd_s.len && es.bd_t[es.bd_s[k]] == BT_NSM { let m = es.bd_s[k]; es.bd_w[m] = to; k += 1; }
}
fn bidi_neutral(es: Es&, sos: i64, eos: i64, e: i64) {
    let n = es.bd_s.len;
    var prev = sos;
    var j: i64 = 0;
    while j < n {
        let s = bidi_strong(es.bd_w[es.bd_s[j]]);
        if s >= 0 { prev = s; j += 1; continue; }
        var z = j;
        var next = eos;
        while z < n { let t = bidi_strong(es.bd_w[es.bd_s[z]]); if t >= 0 { next = t; break; } z += 1; }
        var to = e;
        if prev == next { to = prev; }
        for k in j..z { let q = es.bd_s[k]; es.bd_w[q] = to; }
        j = z;
    }
}

// --------------------------------------------------------------------- lines
// The innermost inline box a leaf is in, or is.
fn bidi_holder(es: const Es&, it: LItem) -> i64 {
    if it.k == IT_OPEN || it.k == IT_CLOSE { return it.box; }
    return es.boxes[it.box].parent;
}
fn bidi_in(es: const Es&, it: LItem, b: i64) -> bool {
    var q = bidi_holder(es, it);
    while q >= 0 && es.boxes[q].kind == BX_INLINE { if q == b { return true; } q = es.boxes[q].parent; }
    return false;
}
fn bidi_blank(es: const Es&, it: LItem) -> bool {
    if it.k == IT_SPACE || it.k == IT_BR { return true; }
    // Under break-spaces these advances belong to the run, including
    // at a soft break between words of the opposite direction.
    return it.k == IT_WORD && it.n == 1 && es.ltext[it.s] == 32 &&
        s_kw(es,es.boxes[it.box].st,X_WHITE_SPACE) != W_BREAK_SPACES;
}
fn bidi_leaf(es: const Es&, it: LItem) -> bool {
    return it.k == IT_WORD || it.k == IT_ATOM || it.k == IT_BR || it.k == IT_SPACE && it.w > 0.0 || abs_placeholder(es, it);
}
// The leaves of items p..e, as they're seen, into es.bd_v.
fn bidi_order(es: Es&, p: i64, e: i64) {
    es.bd_v.clear();
    es.bd_k.clear();
    for j in p..e {
        let it = es.items[j];
        // Keep block placeholders in visual order for the static line
        // decision. They have no advance or inline fragments of their own.
        var leaf = bidi_leaf(es, it) || it.k == IT_ABS;
        if it.k == IT_OPEN {
            // one with nothing in it stands for itself
            leaf = true;
            for k in j + 1..e { let x = es.items[k]; if x.k == IT_CLOSE && x.box == it.box { break; } if bidi_leaf(es, x) { leaf = false; break; } }
        }
        else if it.k == IT_CLOSE {
            leaf = true;
            for k in p..j { let x = es.items[k]; if bidi_in(es, x, it.box) && (x.k == IT_OPEN || bidi_leaf(es, x)) { leaf = false; break; } }
        }
        if leaf { es.bd_v.push(j); es.bd_k.push(it.lv); }
        else if it.rev && (it.k == IT_OPEN || it.k == IT_CLOSE) { es.bd_v.push(-1); es.bd_k.push(it.lv); }
    }
    let n = es.bd_v.len;
    var z = n;
    while z > 0 && (es.bd_v[z - 1] < 0 || bidi_blank(es, es.items[es.bd_v[z - 1]])) { z -= 1; if es.bd_v[z] >= 0 { let pl = es.items[es.bd_v[z]].pl; es.bd_k[z] = pl; } }
    bidi_reorder(es);
    var to: i64 = 0;
    for j in n { let v = es.bd_v[j]; if v >= 0 { es.bd_v[to] = v; to += 1; } }
    es.bd_v.resize(to);
}
// Turn es.bd_v around by the levels in es.bd_k.
fn bidi_reorder(es: Es&) {
    let n = es.bd_v.len;
    var top: i64 = 0;
    for j in n { top = max(top, es.bd_k[j]); }
    var lv = top;
    while lv > 0 {
        var j: i64 = 0;
        while j < n {
            if es.bd_k[j] < lv { j += 1; continue; }
            var q = j;
            while q < n && es.bd_k[q] >= lv { q += 1; }
            var a = j;
            var y = q - 1;
            while a < y {
                let u = es.bd_v[a]; let w = es.bd_v[y]; es.bd_v[a] = w; es.bd_v[y] = u;
                let s = es.bd_k[a]; let t = es.bd_k[y]; es.bd_k[a] = t; es.bd_k[y] = s;
                a += 1; y -= 1;
            }
            j = q;
        }
        lv -= 1;
    }
}
// Resolve embedding levels without reordering or modifying the source.
// Canvas needs the logical offsets for its TextMetrics methods.
fn text_levels(es: Es&, lo: i64, n: i64, rtl: bool, plain: bool) -> i64 {
    es.bd_c.clear(); es.bd_t.clear(); es.bd_w.clear(); es.bd_l.clear(); es.bd_m.clear(); es.bd_i.clear();
    for i in n { let t = unit_class(es, lo + i); bidi_add(es, es.ltext[lo + i] as i64, t, i); }
    bidi_match(es);
    var pl = css_yes(rtl);
    if plain { let d = bidi_first(es, 0, n); if d >= 0 { pl = d; } else { pl = 0; } }
    bidi_levels(es, pl);
    return pl;
}
// Put the characters es.ltext[lo..lo+n], a line of their own, in the order
// they're drawn. Does it read from right to left?
fn bidi_text(es: Es&, lo: i64, n: i64, rtl: bool, plain: bool) -> bool {
    var need = rtl;
    for i in n { if unit_is_bidi(es.ltext[lo + i] as i64) { need = true; break; } }
    if !need { es.bd_v.clear(); return false; }
    let pl = text_levels(es, lo, n, rtl, plain);
    return bidi_row(es,lo,n,0,pl,true);
}
// The embedding levels are paragraph-relative. Keep the visual index
// map relative to the row for caret hit testing.
fn bidi_row(es: Es&, lo: i64, n: i64, start: i64, pl: i64, reset: bool) -> bool {
    es.bd_v.clear(); es.bd_k.clear();
    for i in n { let l = es.bd_l[start + i]; es.bd_v.push(i); es.bd_k.push(l); }
    var z = n;
    while reset && z > 0 && es.bd_t[start + z - 1] == BT_WS { z -= 1; es.bd_k[z] = pl; }
    bidi_reorder(es);
    for i in n {
        let v = es.bd_v[i];
        var c = es.bd_c[start + v];
        if es.bd_k[i] % 2 == 1 { c = bidi_mirror(c); }
        es.ltext[lo + i] = c as u16;
    }
    // surrogates and marks go after what they belong to
    var i: i64 = 0;
    while i < n {
        if es.bd_k[i] % 2 == 0 { i += 1; continue; }
        let u = es.ltext[lo + i] as i64;
        let low = u >= 0xDC00 && u < 0xE000;
        if !low && es.bd_t[start + es.bd_v[i]] != BT_NSM { i += 1; continue; }
        var e = i;
        while e + 1 < n && es.bd_k[e] == es.bd_k[i] && (es.bd_t[start + es.bd_v[e]] == BT_NSM || es.ltext[lo + e] as i64 >= 0xDC00 && (es.ltext[lo + e] as i64) < 0xE000) { e += 1; if low { break; } }
        var a = i;
        var y = e;
        while a < y {
            let p = es.ltext[lo + a]; let q = es.ltext[lo + y]; es.ltext[lo + a] = q; es.ltext[lo + y] = p;
            let v = es.bd_v[a]; es.bd_v[a] = es.bd_v[y]; es.bd_v[y] = v;
            a += 1; y -= 1;
        }
        i = e + 1;
    }
    return pl == 1;
}
fn bidi_seen(es: const Es&, lo: i64, hi: i64, b: i64) -> bool {
    for v in lo..hi {
        let it = es.items[es.bd_v[v]];
        if it.k == IT_ABS && !abs_placeholder(es, it) { continue; }
        if bidi_in(es, it, b) { return true; }
    }
    return false;
}
fn line_has(es: const Es&, p: i64, e: i64, k: i64, b: i64) -> bool {
    for j in p..e { if es.items[j].k == k && es.items[j].box == b { return true; } }
    return false;
}
// Place a line's items, the first of them at x.
fn bidi_line(es: Es&, p: i64, e: i64, x: f64, ln: const LineAt&, groups: const InlineGroup[:]) {
    let om = es.opens.len;
    bidi_order(es, p, e);
    let n = es.bd_v.len;
    var cx = x;
    for v in n + 1 {
        if v < n {
            let item = es.items[es.bd_v[v]];
            if item.k == IT_ABS && !abs_placeholder(es, item) { continue; }
        }
        es.bd_p.clear();
        if v < n {
            var q = bidi_holder(es, es.items[es.bd_v[v]]);
            while q >= 0 && es.boxes[q].kind == BX_INLINE { es.bd_p.push(q); q = es.boxes[q].parent; }
        }
        let deep = es.bd_p.len;
        var same: i64 = 0;
        while om + same < es.opens.len && same < deep && es.opens[om + same].box == es.bd_p[deep - 1 - same] { same += 1; }
        while es.opens.len > om + same {
            let o = es.opens[es.opens.len - 1];
            es.opens.resize(es.opens.len - 1);
            var k = IT_CLOSE;
            if is_rtl(es, o.box) { k = IT_OPEN; }
            let ends = line_has(es, p, e, k, o.box) && !bidi_seen(es, v, n, o.box);
            if ends {
                let edge = bx_br(es, o.box) + bx_pr(es, o.box);
                cx = inline_edge_x(es, o.box, cx, edge + bx_mr(es, o.box));
                cx += edge;
            }
            inline_frag(es, o.box, ln.x0 + o.x, ln.x0 + cx, ln.y0 + ln.base + o.shift, o.cont, !ends);
            if ends { cx += bx_mr(es, o.box); }
        }
        for c in same..deep {
            let b = es.bd_p[deep - 1 - c];
            var k = IT_OPEN;
            if is_rtl(es, b) { k = IT_CLOSE; }
            let starts = line_has(es, p, e, k, b) && !bidi_seen(es, 0, v, b);
            // Visual order can reopen the same logical inline more
            // than once. Reuse its measured baseline on every run.
            var group: i64 = 0;
            if groups.len > 0 && (layout_flags(es, es.boxes[b].st) & LF_VA_BASELINE) == 0 {
                while group < groups.len && groups[group].box != b { group += 1; }
            }
            let parent = if es.opens.len > om { es.opens[es.opens.len - 1].shift } else { 0.0 };
            let sh = inl_position(es, b, parent, ln.a, ln.d, groups, group);
            if starts {
                cx = inline_edge_x(es, b, cx, bx_ml(es, b) + bx_bl(es, b) + bx_pl(es, b));
                cx += bx_ml(es, b);
            }
            es.opens.push(OpenI { box: b, x: cx, shift: sh, cont: !starts });
            if starts { cx += bx_bl(es, b) + bx_pl(es, b); }
        }
        if v == n { break; }
        var shift = 0.0;
        if es.opens.len > om { shift = es.opens[es.opens.len - 1].shift; }
        let it = es.items[es.bd_v[v]];
        if it.k != IT_OPEN && it.k != IT_CLOSE {
            place_leaf(es, it, cx, shift, ln);
            if it.k != IT_BR { cx += it.w; }
        }
    }
}
