---
status: accepted
date: 2026-12-24
decision-makers: Juan C. Yamacho H.
---

# Give each host of an installation an address with a door on platforms with one address per container

## Context and Problem Statement

An installation is one container that answers on three hosts: the website, the agent with the panel, and the preview. The proxy inside the container chooses the part by the host name of the request. The agent's interface and the development server of the preview each expect to own the root of their origin, so the three cannot share a host.

Some hosting platforms give each container an address with HTTPS, so that a person can install software without a domain and without DNS changes. They give only one such address for each container. On Railway, for example, a service has one generated domain, and more domains must belong to the user.

How can a person install Obrador with its three hosts on such a platform, without a domain of their own?

## Decision Drivers

* A person installs Obrador by filling in a form, without a domain, DNS changes or a terminal.
* The three hosts stay separate origins.
* The services keep one way to choose the part, the accounts and the images: the host of the request.
* The image of an installation is already large, so what is added next to it is small.
* The work to build, publish and update what an installation runs.

## Considered Options

* Doors that run an official proxy image
* Doors that run the image of the installation
* Doors that run an image of their own
* One host with a path for each part
* A domain of the user

## Decision Outcome

Chosen option: "Doors that run an official proxy image", because it gives the three hosts an address without a domain, and adds little next to the installation: a small image that others build and publish, and that does not change with each version of Obrador.

A door is a container that runs only a proxy. It sends every request to the installation over the platform's private network and keeps the host name and the headers of the platform's proxy. An installation has one door for the agent and one for the preview. The website uses the address of the installation itself. The proxy is Caddy, because its configuration for this is short enough to be a variable of the container.

### Consequences

* Good, because a platform's template can create a complete installation from an email address.
* Good, because the installation treats a request that came through a door like any other request, so the checks for the agent, the panel and the preview stay in one place.
* Good, because a new version of Obrador does not change the doors, so a person updates only the installation.
* Bad, because an installation on such a platform is three containers, and a person sees three services.
* Bad, because each installation has its own copy of the configuration of its doors, so a later change to that configuration does not reach existing installations.
* Bad, because a second proxy, besides the one inside the installation, needs updates.
* Bad, because the generated addresses have no common domain that can share a cookie, so an administrator signs in once on the website and once on the agent.

### Confirmation

An automatic test starts an installation and a door, and checks that a request through the door reaches the part that its host names, with the original scheme.

## Pros and Cons of the Options

### Doors that run an official proxy image

* Good, because the image is small: 25 MB to download for Caddy.
* Good, because there is no image to build or publish.
* Bad, because the configuration must travel outside the image, in the settings of the container.

### Doors that run the image of the installation

* Good, because the image already contains a proxy, and it can contain the configuration of a door.
* Bad, because each door downloads almost 600 MB to run a proxy.
* Bad, because the doors change with each version of Obrador, so a person updates three services.

### Doors that run an image of their own

The image contains only a proxy and its configuration.

* Good, because a door starts from a small image, and an update of the image can change the configuration.
* Bad, because there is a second image to build, publish and update.

### One host with a path for each part

* Good, because an installation is one container with one address.
* Bad, because the agent's interface and the development server do not work under a path without changes to them.
* Bad, because the website, which the agent writes, would share an origin with the panel and the agent. Its code could then act in them with the administrator's session.

### A domain of the user

* Good, because an installation is one container, and one sign-in covers the website and the agent.
* Bad, because the person must own a domain and create DNS records before the first start.
* Bad, because a platform can limit the domains of a container. Railway's Hobby plan allows two for each service, and an installation has three hosts.

## More Information

Railway documents [one generated domain for each service](https://docs.railway.com/cli/domain) and [the limits of custom domains](https://docs.railway.com/networking/domains/working-with-domains).

[ADR-0003](0003-run-every-part-of-an-installation-in-one-container.md) stays valid: a door holds no part of the installation, and the installation does not start or stop it.

Revisit this decision if the platforms that Obrador supports give a container several addresses.
