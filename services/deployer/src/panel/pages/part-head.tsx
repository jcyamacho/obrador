import type { JSX } from "hono/jsx/jsx-runtime";

type PartHeadProps = { name: string; icon: JSX.Element; badge: JSX.Element };

// The cards of the overview share this line, so the state of each one is in the same place.
export function PartHead({ name, icon, badge }: PartHeadProps): JSX.Element {
  return (
    <div class="part-head">
      <h2>
        {icon}
        {name}
      </h2>
      {badge}
    </div>
  );
}
