// Preloaded into the host while it runs web-platform-tests: the hostnames they
// use are this machine, which spares editing /etc/hosts.
import dns from 'node:dns';
const lookup = dns.lookup;
dns.lookup = (name, options, done) => {
  if (typeof options === 'function') [options, done] = [{}, options];
  if (!/(^|\.)(not-)?web-platform\.test$/.test(name) || /nonexistent/.test(name)) return lookup(name, options, done);
  if (options?.all) done(null, [{ address: '127.0.0.1', family: 4 }]);
  else done(null, '127.0.0.1', 4);
};
