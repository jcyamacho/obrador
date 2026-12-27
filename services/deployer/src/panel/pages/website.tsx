import type { Child } from "hono/jsx";
import type { JSX } from "hono/jsx/jsx-runtime";
import type { Status } from "@/deployer.ts";
import type { Place } from "@/panel/layout.tsx";
import { ConfirmedAction } from "./confirmed-action.tsx";
import { OpenIcon, StartIcon, WebsiteIcon } from "./icons.tsx";
import { OpenLink } from "./open-link.tsx";
import { PartHead } from "./part-head.tsx";
import { PostForm } from "./post-form.tsx";
import { StateBadge } from "./state-badge.tsx";
import { Time } from "./time.tsx";
import { VersionName } from "./version-name.tsx";

type HeroProps = {
  // Tells the state of the card apart by its look.
  look: "hero" | "hero hero-off" | "hero hero-offline";
  badge: JSX.Element;
  title: Child;
  sub: Child;
  place: Place | undefined;
  open: Child;
  power: Child;
};

function Hero({ look, badge, title, sub, place, open, power }: HeroProps): JSX.Element {
  return (
    <section class={look} aria-label="Website">
      <PartHead name="Website" icon={<WebsiteIcon />} badge={badge} />
      <p class="hero-title">{title}</p>
      <p class="hero-sub">{sub}</p>
      {place === undefined ? null : <p class="host">{place.host}</p>}
      <div class="part-actions">
        {open}
        <div class="part-power">{power}</div>
      </div>
    </section>
  );
}

function OpenWebsite({ place }: { place: Place | undefined }): JSX.Element | null {
  if (place === undefined) return null;
  return (
    <OpenLink href={place.href} primary={true}>
      Open the website
    </OpenLink>
  );
}

function TakeOffline(): JSX.Element {
  return (
    <ConfirmedAction
      action="/_obrador/website/offline"
      label="Take offline"
      question="Take the website offline?"
      confirm="Yes, take it offline"
    >
      Visitors see a closed page until you put the website online again. No data is deleted.
    </ConfirmedAction>
  );
}

type WebsiteCardProps = { status: Status; place: Place | undefined };

export function WebsiteCard({ status, place }: WebsiteCardProps): JSX.Element {
  const { active } = status;

  if (status.website === "offline") {
    return (
      <Hero
        look="hero hero-offline"
        badge={<StateBadge visual="stopped" label="Offline" />}
        title="Your website is offline"
        sub={
          active === null ? (
            "No version can serve now. Visitors see a closed page."
          ) : (
            <>
              Visitors see a closed page. <VersionName id={active.id} /> is ready to return.
            </>
          )
        }
        place={place}
        open={
          <button type="button" disabled>
            <OpenIcon />
            Open the website
          </button>
        }
        power={
          <PostForm action="/_obrador/website/online">
            <button class="primary">
              <StartIcon />
              Put online
            </button>
          </PostForm>
        }
      />
    );
  }

  if (active === null) {
    return (
      <Hero
        look="hero hero-off"
        badge={<StateBadge visual="failed" label="Off" />}
        title="Your website is not serving"
        sub="Visitors see the maintenance page. Go back to a version that worked from the list below."
        place={place}
        open={<OpenWebsite place={place} />}
        power={<TakeOffline />}
      />
    );
  }

  return (
    <Hero
      look="hero"
      badge={<StateBadge visual="active" />}
      title={<VersionName id={active.id} />}
      sub={
        <>
          On your website since <Time iso={active.createdAt} />
        </>
      }
      place={place}
      open={<OpenWebsite place={place} />}
      power={<TakeOffline />}
    />
  );
}
