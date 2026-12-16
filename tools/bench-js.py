#!/usr/bin/env python3
"""Compare standalone Goose engines on Linux. Check every answer against Node."""
import argparse
import resource
import statistics
import subprocess
from pathlib import Path

CASES = {
    "json-array": """
        const values = [];
        for (let i = 0; i < 131072; i++) values.push(i & 255);
        for (let i = 0; i < 4; i++) {
            values[i] = 1000 + i;
            const text = JSON.stringify(values);
            console.log(text.length, text.slice(0, 30), text.slice(-24));
        }
    """,
    "same-value": """
        function classify(x) {
            return Object.is(x, undefined) || Object.is(x, null) || Object.is(x, NaN)
                || Object.is(x, Infinity) || Object.is(x, -Infinity) || Object.is(x, -0);
        }
        const values = [undefined, null, NaN, Infinity, -Infinity, -0];
        for (let i = values.length; i < 131072; i++) values.push(i & 255);
        let count = 0;
        for (let run = 0; run < 2; run++)
            for (const value of values) if (classify(value)) count++;
        console.log(count);
    """,
    "choose": """
        function cheaper(a, b) { return a.price < b.price ? a : b; }
        function cap(x, max) { if (x > max) return max; return x; }
        function run(rows) {
            let sum = 0;
            for (let j = 0; j < 300; j++)
                for (let i = 0; i < rows.length; i++)
                    sum += cap(cheaper(rows[i], rows[j]).price, 200);
            return sum;
        }
        console.log(run(Array.from({length:1000}, (_, price) => ({price}))));
    """,
    "weighted": """
        function cost(a, rate) {
            let s = 0;
            for (let i = 0; i < a.length; i++) s -= a[i] * rate;
            return s;
        }
        const a = Array.from({length: 1000}, (_, i) => i);
        let t = 0;
        for (let j = 0; j < 1000; j++) t += cost(a, 0.125);
        console.log(t);
    """,
    "predicate": """
        function allowed(row, limit) { return row.price <= limit; }
        function count(rows) {
            let n = 0;
            for (let j = 0; j < 700; j++)
                for (let i = 0; i < rows.length; i++)
                    if (allowed(rows[i], j)) n++;
            return n;
        }
        console.log(count(Array.from({length:1000}, (_, price) => ({price}))));
    """,
    "numeric": """
        function energy(n) {
            let s = 0;
            for (let i = 0; i < n; ++i) s += i * i;
            return s;
        }
        console.log(energy(1000000));
    """,
    "array": """
        function sum(a) {
            let s = 0;
            for (let i = 0; i < a.length; i++) s += a[i];
            return s;
        }
        const a = [];
        for (let i = 0; i < 1000; i++) a.push(i);
        let t = 0;
        for (let j = 0; j < 1000; j++) t += sum(a);
        console.log(t);
    """,
    "calls": """
        function mul(x, y, z) { return x * y + z; }
        function calc(n) {
            let s = 0;
            for (let i = 0; i < n; i++) s = mul(i, 2, s);
            return s;
        }
        console.log(calc(750000));
    """,
    "properties": """
        function distance(a, b) { return a.x * b.x + a.y * b.y; }
        function run(a, b, n) {
            let s = 0;
            for (let i = 0; i < n; i++) { a.x += 1; s += distance(a, b); }
            return s;
        }
        console.log(run({x:2, y:3, z:66, l:22, a:1, b:2, c:3, d:4}, {x:8, y:4}, 400000));
    """,
    "records": """
        function run(n) {
            const rows = [];
            for (let i = 0; i < n; i++) rows.push({name:'Hi', price:i, qty:4});
            let t = 0;
            for (let j = 0; j < 10; j++)
                for (let i = 0; i < n; i++) t += rows[i].price * rows[i].qty;
            return t;
        }
        console.log(run(45000));
    """,
    "method": """
        class Counter {
            constructor(x) { this.x = x; }
            add(n) { this.x += n; return this.x; }
        }
        function run(a, n) {
            let t = 0;
            for (let i = 0; i < n; i++) t += a.add(2);
            return t;
        }
        console.log(run(new Counter(1), 450000));
    """,
    "mixed": """
        function run(a, n) {
            let s = 0;
            for (let i = 0; i < n; i++) {
                const o = a[i % a.length];
                if (o.active && o.type === 'x') s += o.value;
                else s -= o.value;
            }
            return s;
        }
        const a = [];
        for (let i = 0; i < 1000; i++) a.push({value:i, active:i%3===0, type:i%2?'x':'y'});
        console.log(run(a, 350000));
    """,
}


def cpu_ms():
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    return 1000 * (usage.ru_utime + usage.ru_stime)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("engines", nargs="*", default=["out/es"])
    parser.add_argument("--runs", type=int, default=5)
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs must be positive")
    print("median CPU ms including startup", *args.engines, sep="\t")
    for case, source in CASES.items():
        expected = subprocess.check_output(["node", "-"], input=source, text=True, timeout=30)
        times = {engine: [] for engine in args.engines}
        for i in range(args.runs):
            start = i % len(args.engines)
            for engine in args.engines[start:] + args.engines[:start]:
                before = cpu_ms()
                actual = subprocess.check_output([Path(engine).resolve()], input=source, text=True, timeout=30)
                times[engine].append(cpu_ms() - before)
                if actual != expected:
                    raise SystemExit(f"{engine} {case} expected {expected!r}, got {actual!r}")
        print(case, *(f"{statistics.median(v):.2f}" for v in times.values()), sep="\t", flush=True)


if __name__ == "__main__":
    main()
