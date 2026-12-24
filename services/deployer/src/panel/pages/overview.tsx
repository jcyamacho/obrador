import type { JSX } from "hono/jsx/jsx-runtime";
import type { BackupFailure } from "@/db/daily-backups.ts";
import type { MediaUsage } from "@/db/media.ts";
import type { Status } from "@/deployer.ts";
import type { Onboarding } from "@/onboarding.ts";
import type { Place } from "@/panel/layout.tsx";
import type { PartsMemory } from "@/process/memory.ts";
import type { ReleaseRecord } from "@/state.ts";
import type { PairingResult } from "@/t3/pairing.ts";
import { BackupFailures } from "./backup-failures.tsx";
import { MemoryBlock } from "./memory.tsx";
import { onboardingBlock } from "./onboarding.tsx";
import { OpenLink } from "./open-link.tsx";
import { AgentCard, PreviewCard } from "./parts.tsx";
import { PostForm } from "./post-form.tsx";
import { ReleaseId } from "./release-id.tsx";
import { RunningOperation } from "./running.tsx";
import { StateBadge, type Visual } from "./state-badge.tsx";
import { Time } from "./time.tsx";

// The owner reads versions, not commit hashes: the image's own release has a name.
function VersionName({ id }: { id: string }): JSX.Element {
  if (id === "seed") return <>Starting version</>;
  return (
    <>
      Version <ReleaseId id={id} />
    </>
  );
}

function ReleaseRow({ release }: { release: ReleaseRecord }): JSX.Element {
  const visual: Visual = release.status;

  return (
    <tr class={`row-${visual}`}>
      <td>
        <StateBadge visual={visual} />
      </td>
      <td>
        <VersionName id={release.id} />
        {release.status === "failed" ? (
          <span class="detail">
            Failed at {release.failedStep ?? "an unknown step"}: {release.error ?? ""}
          </span>
        ) : null}
      </td>
      <td>
        <Time iso={release.createdAt} />
      </td>
      <td class="row-actions">
        {release.status === "healthy" ? (
          <PostForm action="/_obrador/rollback" fields={{ release: release.id }}>
            <button>Go back to this version</button>
          </PostForm>
        ) : null}
        <a href={`/_obrador/logs?kind=deploy&release=${release.id}`}>Build log</a>{" "}
        {release.status === "failed" ? null : (
          <a href={`/_obrador/logs?kind=release&release=${release.id}`}>Release log</a>
        )}
      </td>
    </tr>
  );
}

function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function MediaUsageLine({ usage }: { usage: MediaUsage | null }): JSX.Element | null {
  if (usage === null) return null;
  const images = usage.images === 1 ? "1 image" : `${usage.images} images`;
  return (
    <div>
      <dt>Images</dt>
      <dd>
        {images}, {megabytes(usage.bytes)}
      </dd>
    </div>
  );
}

// Everything that the page shows. It travels to the browser as JSON, so it holds only plain data.
export type OverviewData = {
  status: Status;
  onboarding: Onboarding;
  // True when the appliance was started with a model credential in its environment.
  modelCredentialConfigured: boolean;
  media: MediaUsage | null;
  backupFailures: readonly BackupFailure[];
  // Undefined when the installation cannot tell the memory of its parts apart, and null when the
  // memory cannot be read now.
  memory?: PartsMemory | null | undefined;
  places: readonly Place[];
  // The answer to a pairing link created from the agent's card.
  pairing: PairingResult | null;
};

export function Overview(data: OverviewData): JSX.Element {
  const { status, onboarding, media, backupFailures, memory, places, pairing } = data;
  const place = (name: string) => places.find((entry) => entry.name === name);
  const newestFirst = [...status.releases].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const active = status.active;
  const website = place("App");
  const openWebsite =
    website === undefined ? null : (
      <div class="hero-open">
        <OpenLink href={website.href} primary={true}>
          Open the website
        </OpenLink>
        <span class="host">{website.host}</span>
      </div>
    );

  const hero =
    active === null ? (
      <section class="hero hero-off">
        <StateBadge visual="failed" label="Off" />
        <div class="hero-main">
          <p class="hero-title">Your website is not serving</p>
          <p class="hero-sub">
            Visitors see the maintenance page. Go back to a version that worked from the list below.
          </p>
        </div>
        {openWebsite}
      </section>
    ) : (
      <section class="hero">
        <StateBadge visual="active" />
        <div class="hero-main">
          <p class="hero-title">
            <VersionName id={active.id} />
          </p>
          <p class="hero-sub">
            On your website since <Time iso={active.createdAt} />
          </p>
        </div>
        {openWebsite}
      </section>
    );

  return (
    <>
      <h1>On your website</h1>
      {hero}
      <BackupFailures failures={backupFailures} />
      {status.running === null ? null : <RunningOperation holder={status.running} />}
      {status.pending.length === 0 ? null : (
        <section class="card pending-card">
          <StateBadge visual="pending" label={`${status.pending.length} awaiting approval`} />{" "}
          <a href="/_obrador/approvals">Review the diff</a>
        </section>
      )}
      <section class="parts" aria-label="Agent and preview">
        <AgentCard status={status} place={place("Agent")} pairing={pairing} />
        <PreviewCard status={status} place={place("Preview")} />
      </section>
      {memory === undefined ? null : (
        <MemoryBlock memory={memory} agentRunning={status.agent === "running"} />
      )}
      {onboardingBlock(onboarding, {
        places,
        deployMode: status.deployMode,
        modelCredentialConfigured: data.modelCredentialConfigured,
      })}
      <h2>All versions</h2>
      <dl class="facts">
        <div>
          <dt>Last publish</dt>
          <dd>
            {status.lastDeploy === null ? (
              "never"
            ) : (
              <>
                <ReleaseId id={status.lastDeploy.release} /> {status.lastDeploy.status}
              </>
            )}
          </dd>
        </div>
        <MediaUsageLine usage={media} />
      </dl>
      {newestFirst.length === 0 ? (
        <p class="empty">No release yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>State</th>
              <th>Version</th>
              <th>Published</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {newestFirst.map((release) => (
              <ReleaseRow key={release.id} release={release} />
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

export function overviewPage(data: OverviewData): JSX.Element {
  return (
    <div id="overview">
      <Overview {...data} />
    </div>
  );
}
