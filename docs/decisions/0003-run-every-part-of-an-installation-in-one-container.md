---
status: accepted
date: 2026-12-20
decision-makers: Juan C. Yamacho H.
---

# Start and stop every part of an installation without access to the container runtime by running them in one container

## Context and Problem Statement

An installation has three kinds of parts:

* The stable services: the proxy, the auth server, the media service and the deployer.
* The agent and its live preview.
* The releases of the app.

The deployer publishes the app. It starts a new release next to the current one, checks that the new release answers, moves the traffic to it and stops the old release. It also keeps earlier releases, so that it can go back to one of them.

In the first design, an installation was a group of containers: one for each release of the app, one for the agent, one for the deployer and one for a PostgreSQL database server. The deployer started a container for the new release, moved the traffic to it and removed the old container. The app could also run as several instances at the same time, which shared the database server.

To start and stop containers, the deployer needs access to the container runtime of the host, such as Docker. Many hosting platforms do not give that access to a container.

The releases are not the only parts to start and stop. The agent and its preview hold memory while nobody uses them, so an installation also needs a way to stop them and start them again.

How can an installation start and stop its releases, and the parts that nobody is using, on any host that runs containers?

## Decision Drivers

* An installation runs on hosting platforms that give no access to the container runtime.
* The deployer has no control over the host.
* The deployer can start a release, check it and move the traffic to it without an interruption.
* The installation can stop the parts that nobody is using.
* The agent is isolated from the stable services and from the production data.
* The load that one installation can serve.
* The work to install, update and back up an installation.

## Considered Options

* One container for each part, with a deployer that controls the container runtime
* Two containers: one for the agent and one for the rest
* Every part in one container

## Decision Outcome

Chosen option: "Every part in one container", because it is the only option in which the installation itself starts and stops every part, on any host, without control over the host. Every part is a process, so the deployer can start a release and can stop the agent or the preview.

The option with two containers puts a container boundary around the agent. That boundary does not close the two ways in which the agent reaches production, and the installation could no longer stop the agent. So it costs more than it gives.

* An installation is one container with one volume.
* A process supervisor in the image starts the stable services and the agent.
* The deployer starts and stops each release as a process, not as a container. It does the same with the live preview.
* A part that nobody is using is stopped as a process, from inside the container. Today the deployer does this for the live preview.
* The app runs as one instance.
* Each part that stores data has its own SQLite file on the volume, so an installation has no database server.
* Unix users and file ownership separate the agent, the app and the stable services, because no container boundary separates them.
* The one container answers on several host names: the website, the agent and the preview. The proxy inside the container receives all the traffic and sends each request to the right part by its host name.

### Consequences

* Good, because an installation runs on any host that runs one container.
* Good, because nobody who takes over the deployer or the agent gets control of the host through the container runtime.
* Good, because an installation is one image and one volume to install, update and back up, with no database server to run.
* Good, because the data is a few SQLite files on one volume, which are easy to copy and to move to another host.
* Bad, because the app cannot run as several instances. An installation serves only the load that one instance of the app with a SQLite database can serve.
* Bad, because Unix users isolate less than containers do. All parts share one network interface, so the agent can listen on the port of a service that has stopped. A flaw that lets one Unix user become another gives the agent the stable services and the production data.
* Good, because the installation can stop any part that nobody is using, without help from the host.
* Bad, because the host sees one container and cannot stop one part of it. The installation must stop idle parts itself. Today it stops the preview, but the agent holds its memory all the time.
* Bad, because all parts share the memory and the processor of one container. A build that the agent starts competes with the published app.
* Bad, because one container with several host names is unusual. Hosting platforms usually give each container its own host name, so an administrator must point several host names at the same container.
* Bad, because the image must supervise processes, and the deployer must manage processes, ports and Unix users. A container platform would otherwise do that work.

### Confirmation

Inspected on 20 December 2026, by reading the code and the documentation and without running them:

* An installation is one container with one volume.
* A process supervisor starts the proxy, the auth server, the media service, the deployer and the agent.
* The deployer starts each release as a process of its own Unix user, on its own port, and stops the previous release after it moves the traffic.
* The databases are SQLite files on the volume.

## Pros and Cons of the Options

### One container for each part, with a deployer that controls the container runtime

The deployer creates one container for each release and removes the old ones. A PostgreSQL server in its own container holds the data.

* Good, because a container boundary isolates the agent from the stable services and from the production data.
* Good, because the app can serve more load by running as several instances that share the database server.
* Good, because each part can be stopped and can have its own limits of memory and processor.
* Bad, because many hosting platforms give a container no access to the container runtime, so an installation cannot run there.
* Bad, because access to the container runtime is control over every container of the host, and usually over the host itself. That risk is larger than the risks that separate containers remove.
* Bad, because an installation is several containers to install, connect and update together.

### Two containers: one for the agent and one for the rest

The agent moves to a second container, with everything that runs its code before a release: the preview, the builds, the workspace and the development database. The proxy, the auth server, the media service, the deployer, the releases and the production data stay in the first container. The deployer still starts releases as processes. All host names point at the first container, and its proxy sends the traffic of the agent and of the preview to the second container over a private network.

* Good, because a container boundary separates the agent from the stable services and from the production data.
* Good, because the agent's container can have its own limits of memory and processor, so a build does not compete with the published app.
* Good, because the deployer still needs no access to the container runtime to start releases.
* Bad, because the installation cannot stop or start the agent's container without access to the container runtime. Only the hosting platform or a person can.
* Bad, because the boundary does not close the two ways in which the agent reaches production. The agent can act as an administrator who uses it, and the agent writes and builds the code that runs in production.
* Bad, because the deployer and the agent's container must talk over the network with a credential. Today they share a disk and a Unix socket for the builds, the preview and the agent's command-line tool.
* Bad, because an installation becomes two images and two volumes on a host with a private network, and an existing installation must move its data.

### Every part in one container

* Good, because it needs nothing from the host beyond running one container.
* Good, because the deployer needs no control over the host.
* Good, because the installation can stop the agent or the preview as a process.
* Bad, because the isolation between the parts is weaker, and no part can have its own limits of memory and processor.
* Bad, because the app is limited to one instance.

## More Information

This record documents a decision that was made before the decision log existed. Its owner gave the reasons on 20 December 2026: the deployer needed access to the container runtime to manage releases, that access is not always available, and it is a larger security problem than the ones it would solve. Without that access the app could not run as several instances, so the design became simpler: one instance of the app. With everything in one image, a PostgreSQL server no longer made sense, and each part got its own SQLite file, which is also easier to move. An installation is meant for the load that one instance can serve, not for large amounts of data or traffic.

The option with two containers was not examined when the decision was made. It was examined on 20 December 2026, and the decision stayed the same.

Revisit this decision in two cases:

* The installation closes the ways in which the agent acts as an administrator. The container boundary would then be the weakest barrier that remains between the agent and production.
* A build that takes memory or processor from the published app becomes a real problem, because only separate containers give each part its own limits.
