---
status: accepted
date: 2026-12-19
decision-makers: Juan C. Yamacho H.
---

# Start the live preview on demand behind a connection gate in the deployer

## Context and Problem Statement

When an installation has a preview host, the deployer starts the app's dev server with the container and keeps it running for as long as the container runs. An administrator looks at the preview only while a change is being reviewed, so the dev server holds its memory for most of the day without serving anyone. On one installation measured on 2026-12-19, the dev server held 425 MiB of resident memory while idle. That was about a third of the memory of all processes in the container, and more than twice the 193 MiB that two Obrador services and the published app held together.

The preview has two entries. The administrator's browser reaches it through the proxy, on the preview host. The agent's browser runs inside the container and opens the preview's loopback port directly, without the proxy. Apps that already exist were made from earlier templates, and their agent guide names that loopback address. An image update does not change those apps.

How can an installation stop paying for the dev server while nobody uses the preview, and still serve it through both entries?

## Decision Drivers

* Memory that the container holds while nobody reviews a change.
* Both entries to the preview behave the same.
* Apps made from earlier templates keep working without a change to their code or their agent guide.
* The deployer does not interpret content that agent-written code produces.
* No new long-running process, because each one costs memory of its own.
* The delay before the preview answers stays short and bounded.

## Considered Options

* Keep the dev server always running
* Connection gate in the deployer on the preview port
* Wake the dev server from the proxy
* Hand the preview port to the dev server after it starts
* Manual start and stop

## Decision Outcome

Chosen option: "Connection gate in the deployer on the preview port", because it is the only option that frees the memory without a person's action and covers both entries, including the agent's browser, which never passes through the proxy.

The deployer listens on the preview's loopback port. The dev server moves to another loopback port, which the deployer already chooses when it starts the dev server. When a connection arrives and the dev server is stopped, the deployer starts it, waits until it accepts connections, and then relays bytes in both directions without reading them. When no connection has been open for the idle period, the deployer stops the dev server. The idle period is a setting, `PREVIEW_IDLE_MINUTES`, with a default of 15. The value 0 keeps the dev server always running.

### Consequences

* Good, because the dev server's memory is free whenever no connection to the preview is open: 425 MiB on the measured installation.
* Good, because the template does not change, so apps made from earlier templates work as before.
* Good, because the proxy's configuration does not change: the preview keeps its address.
* Bad, because the first request after a stop waits for the dev server to start, and waits longer when dependencies must be installed first.
* Bad, because all preview traffic passes through the deployer's process. Work that blocks the deployer delays the preview, and the gate needs a limit on open connections so that the preview cannot exhaust the deployer.
* Bad, because a browser tab left open on the preview keeps a connection open, and the dev server then never stops.
* Bad, because the preview gains a state, sleeping, that the status command and the panel must show as different from a preview that is off.
* Neutral, because the preview is stopped after a container start until its first use.

### Confirmation

Planned, not yet done:

* Tests of the gate with real sockets: a first connection starts the dev server, bytes pass in both directions, the dev server stops after the idle period with no open connection, and connections over the limit are refused.
* On an installation, compare the container's memory with the preview stopped and running, and measure the time from the first request to the first response.
* On an installation, check whether the agent's browser closes its connections to the preview when a session ends.

## Pros and Cons of the Options

### Keep the dev server always running

* Good, because the preview answers at once.
* Good, because nothing changes.
* Bad, because the dev server's memory is held all the time.

### Connection gate in the deployer on the preview port

* Good, because one mechanism covers the proxy entry and the agent's direct entry.
* Good, because open connections are counted exactly, so the dev server never stops under someone who is using it.
* Good, because the gate relays bytes and reads no HTTP, so it works for pages and WebSockets alike and the deployer parses nothing that the agent's code produced.
* Good, because it needs no new process.
* Bad, because preview traffic depends on the deployer's process.
* Bad, because a waiting client sees no progress while the dev server starts.

### Wake the dev server from the proxy

The proxy sends preview requests to the deployer while the dev server is down, and the deployer starts it and answers with a page that reloads itself.

* Good, because preview traffic never passes through the deployer.
* Good, because the administrator sees that the preview is starting.
* Bad, because the agent's browser does not pass through the proxy, so it cannot wake the preview.
* Bad, because the deployer does not see the agent's use of the preview and could stop the dev server during it.

### Hand the preview port to the dev server after it starts

The deployer listens on the preview port only while the dev server is stopped. On the first request it answers with a page that reloads itself, releases the port, and starts the dev server on that port. It counts open connections by reading the kernel's socket table.

* Good, because no preview traffic passes through the deployer once the dev server runs.
* Good, because both entries are covered.
* Bad, because requests fail between the release of the port and the moment the dev server listens.
* Bad, because counting connections depends on a Linux-only interface.
* Bad, because a client that is not a browser receives the starting page as if it were the app's answer.

### Manual start and stop

A control in the panel and a command for the agent start and stop the dev server.

* Good, because it is the smallest change.
* Bad, because the memory is freed only when a person remembers to stop the preview.
* Bad, because agents that follow the guide of an earlier template treat a stopped preview as a preview that does not exist.

## More Information

Assumptions that the outcome depends on:

* The dev server starts in a few seconds when dependencies are already installed. This is not measured.
* The agent's browser does not keep a tab open on the preview after a session ends. This is not known. If it does, the dev server never stops and this decision saves nothing.
* A default idle period of 15 minutes is long enough that an administrator who is reviewing a change does not meet a stopped preview.

Revisit this decision if a measurement contradicts one of these assumptions, or if relaying the preview's traffic turns out to disturb deploys.
