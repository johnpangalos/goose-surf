var values: u32[>..] = [];
export fn adjust(n: i32, key: i32) -> i32 {
    values.resize(n, 0);
    var x: u32 = key as! u32;
    for i in values.len {
        x = ((x as i64) * 65537 + 31) as! u32;
        values[i] = x;
    }
    var sum: u32 = 0;
    for i in values.len {
        let v = values[i];
        let luma = ((v & 255) * 29 + ((v >> 8) & 255) * 150 + ((v >> 16) & 255) * 77) >> 8;
        values[i] = 0xFF000000 | luma * 65793;
        sum += luma;
    }
    return sum as! i32;
}
fn main() {}
