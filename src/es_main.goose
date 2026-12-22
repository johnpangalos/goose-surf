// Standalone JS engine driver: runs a script from stdin and prints console output.
import es_lib;
import es_lib2;
import es_lib3;
import es_regex;
import es_run;
import es_jit;
import es_host_stub;
import os;

fn main() {
    var mode: u8[>..] = [];
    if arg_count() == 2 { arg(1, mode); }
    re_buffer_boundaries = mode[..] == "--regexp-buffer-boundaries";
    var es = Es {};
    es_init(es);
    var input: u8[>..] = [];
    read_stdin(input);
    let v, ok = run_script_text(es, input[..]);
    run_event_loop(es, 1000000);
    write_stdout(es.console[..]);
}
