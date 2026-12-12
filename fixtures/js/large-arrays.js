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
