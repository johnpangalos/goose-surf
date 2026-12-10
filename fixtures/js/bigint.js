const l=(...a)=>console.log(...a.map(x=>typeof x==='bigint'?x+'n':x));
l(42n, typeof 1n, 0n?1:2, -0n, 2n**64n, (2n**200n).toString(), 10n**40n/7n**20n, -(10n**30n)%12345678901234567n);
l(123456789012345678901234567890n*987654321098765432109876543210n);
let f=1n;for(let i=1n;i<=60n;i++)f*=i;l(f, f/(2n**100n), f%(10n**37n+1n));
l(0xffn, 0b101n, 0o17n, 1_000n, BigInt('0x1f'), BigInt(' 12 '), BigInt(1e21), BigInt(true), BigInt(-5));
l(5n<6, 5n==5, 5n===5, 2n>1.5, '10'>9n, 1n<NaN, 1n=='1', [3n,1n,2n].sort().join(), -3n/2n, -3n%2n, 7n/-2n);
l(1n<<70n, -1n>>3n, -9n>>1n, (1n<<70n)>>65n, -5n&3n, -5n|3n, -5n^3n, ~5n, 12345678901234567890n & 0xffffffffn);
l(BigInt.asUintN(64,-1n), BigInt.asIntN(8,255n), BigInt.asIntN(64,2n**63n), BigInt.asUintN(8,257n), BigInt.asIntN(3,-5n));
l(Number(2n**53n+1n), Number(2n**1023n), Number(2n**1024n), Number(-12345678901234567890123n), parseInt('12n'), +(1n).toString());
l((255n).toString(16), (-255n).toString(2), (10n**25n).toString(36), (1234567n).toLocaleString(), String(5n), `${6n}`, 'a'+7n);
let x=5n; x++; l(x, x++, ++x, x--, -x); x**=3n; l(x); x<<=2n; l(x);
for (const c of ['1n+1','+1n','Math.max(1n)','1n/0n','2n**-1n','BigInt(1.5)','BigInt("abc")','new BigInt(1)','JSON.stringify({a:1n})','1n>>>0n','BigInt(undefined)','BigInt(Symbol())','Number.prototype.valueOf.call(1n)']) try { l(c, eval(c)); } catch(e) {
  // V8 versions disagree on the diagnostic text for negative exponents.
  if (c === '2n**-1n') l(c, e.name);
  else l(c, e.name, e.message);
}
const m=new Map([[1n,'a']]); l(m.get(1n), m.get(1), new Set([1n,1n,2n]).size, [1n,2n].includes(2n), [1n].indexOf(1n), Object.is(1n,1n));
l(Object(1n)+1n, typeof Object(1n), 1n.constructor===BigInt, ({1n:2})[1], Object.prototype.toString.call(1n));
l(10n**100n%(10n**9n+7n), (3n**500n)%(2n**61n-1n), 65536n*65536n-1n, 18446744073709551615n/4294967296n, (2n**128n-1n)/(2n**64n-1n), (2n**96n)/(2n**48n+1n));
let s=0n; for (let i=0n;i<2000n;i++) s+=i*i; l(s, 1n&&2n, 0n||3n, 0n??1n, !0n, isNaN(Number(1n)));
