function tag(a) { return a }
function first(){return tag`abc`}
function second(){return tag`abc`}
const own=first();
console.log(first()===own, second()!==own, own.raw[0]);
const ev1=eval("tag`alpha`"),ev2=eval("tag`beta`");
console.log(ev1!==ev2,ev1[0],ev2[0]);
