# Loading policy for native releases

Use Goose Surf only with trusted fixtures. A test author controls the
document, its resources and the automation client. The host listens on
loopback. Treat a connected CDP client as a local program with access to
the host's files and browser context.

## Allowed destinations

Start the native host with an exact list of the fixture origins needed
by the test. For example, from the project directory run

```sh
KS_FIXTURE_ORIGINS=http://127.0.0.1:8080 tools/limited-browser --port 0
```

With this setting the native broker admits loopback HTTP(S) destinations
on the listed origins and the corresponding WebSocket endpoints. Redirect
targets and worker loads must also qualify. Omitting the list permits
other loopback ports. Do not rely on the Node adapter for enforcement.
Keep other local services separate from the fixtures.

## Public loading

Public network destinations are outside the supported release boundary.
Goose Surf has no public browsing mode. A future release that admits
external content needs a separately reviewed design covering origin
isolation, all network entry points, local resource access, storage and
service lifetime. Decide which destinations the deployment authorizes
before exposing an option to enable it. Apply the same rules to main
documents, redirects, frames, workers, subresources and sockets.

For release evidence, record the reviewed commit, platform and dependency
versions, test results, reviewer and outstanding findings. An independent
reviewer must confirm the isolation boundary before this policy can
change. The local compatibility results and resource checks alone cannot
establish that boundary.
