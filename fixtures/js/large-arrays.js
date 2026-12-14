// Sparse lengths and explicit undefined differ after iteration.
T(() => {
  const a = new Array(8192);
  const sparse = [0 in a, 8189 in a, a.length, Object.keys(a).length];
  const b = [...a];
  a[7121] = 'set';
  a[15] = 'head';
  return [sparse, 0 in b, b.length, Object.keys(a), a[7121], a[7122]];
});
T(() => {
  const value = {x: 4};
  const a = new Array(5000).fill(value);
  a[8].x = 9;
  const r = [a.reverse() === a, a.shift() === value, a.pop() === value, a[400].x];
  delete a[7];
  a[0] = 4;
  a.push(19);
  return [r, a.length, 7 in a, 8 in a, a[0], a[8] === value, a.at(-1), Object.keys(a).length];
});
T(() => {
  const a = Array(7000).fill(-0);
  a.length = 4455;
  a.length = 9000;
  a.fill(2, 20, -50);
  return [a[19], a[20], a[8949], a[8950], 8950 in a, a.length];
});
T(() => {
  const a = new Array(4101).fill(15);
  a.unshift(1,2);
  a.fill(9);
  const v = a.splice(9,3,'a','b');
  return [a.slice(8,12), v, a.length, a[4101]];
});
T(() => {
  const a = new Array(4800).fill(12);
  const b = [...a];
  const sum = (...numbers) => numbers.reduce((a,b) => a+b, 0);
  const left = sum.apply(null,a), right = sum(...a);
  b[4798] = 13;
  return [Math.max(...a), left, right, a[4798], b[4798], b[4799]];
});
T(() => {
  const a = Array(4097).fill(3);
  Object.defineProperty(a, 35, {get(){return 'found'},configurable:true});
  const first = [a[0], a[35], a[36]];
  a.length = 0;
  a.length = 5000;
  a.fill(undefined);
  return [first, a.length, 4096 in a, a[4096]];
});
T(() => {
  const a = new Array(300003);
  for (const i of [0, 3, 255, 256, 511, 512, 20011, 300002]) a[i] = {i};
  const b = [...a];
  delete a[3];
  delete a[20011];
  const before = [Object.keys(a), a.pop().i, 1 in a, 1 in b, b[3].i, a[256] === b[256]];
  a.length = 10500;
  a.length = 256;
  a.length = 62000;
  return [before, Object.keys(a), a[255].i, 256 in a, b[300002].i];
});
T(() => {
  const a = Array(70003).fill('empty');
  a[0] = 'first';
  a[3] = 'a';
  a.fill('b', 249,261);
  a[70002] = 'last';
  delete a[70000];
  const b = [...a];
  const end = a.reverse().shift();
  return [end,a[0],1 in a,a.at(-4),a.at(-1),b[248],b[249],b[260],b[261],b.at(-1)];
});
T(() => {
  const a = Array(40000).fill(2);
  const b = Array(35000).fill(1);
  for (let i=0; i<190; i++) {
    a[i*199] = i;
    b[i*167] = i;
  }
  a.length = 11003;
  a.length = 15000;
  const sum = (arr) => arr.reduce((n,x) => n+x,0);
  return [a[199],b[334],b[34999],a.at(-1),sum(a),sum(b)];
});
// The last array index is valid. The following property is ordinary and
// remains present even when push fails to raise length past the limit.
T(() => {
  const max = 0xffffffff;
  const a = ['head'];
  a.length = max;
  a[max - 1] = 'tail';
  a[2 ** 31] = undefined;
  let outcome;
  try { a.push(7); } catch (e) { outcome = e.name; }
  const state = [a.length, a[0], a.at(-1), 2 ** 31 in a, Object.keys(a), outcome];
  a.length = 1;
  return [state, a.length, a[max], Object.keys(a)];
});
T(() => {
  const a = Array(70003);
  a[1] = 2;
  a[34999] = undefined;
  a[69999] = 3;
  a.unshift('a', 'b');
  const first = a.shift();
  a.reverse();
  return [first, a.length, a[3], a.at(-3), a.at(-1), Object.keys(a)];
});
