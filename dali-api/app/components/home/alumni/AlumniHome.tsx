import type { CSSProperties, ReactNode } from "react";
import { AlumniProfileCard, type AlumniProfileState } from "~/components/home/AlumniProfileCard";
import BakerBanner from "~/components/home/baker/BakerBanner";
import type { TimelineEvent } from "~/components/home/timeline/term-timeline";
import { Card } from "~/components/ui/Card";
import { areaInk, areaTint } from "~/lib/nav-areas";
import { ComingUp } from "./ComingUp";
import type { HomeUpdate } from "./home-updates";
import { LatestUpdates } from "./LatestUpdates";
import { type HomePhoto, LabPhotos } from "./LabPhotos";
import "./alumni-home.css";

export type AlumniHomeData = {
  events: TimelineEvent[];
  updates: HomeUpdate[];
  photos: HomePhoto[];
};

const TONES = { "--area-tint": areaTint("community"), "--area-ink": areaInk("community") } as CSSProperties;

/** Home for alumni: the Baker header, then photos beside what's coming up and what's new. */
export default function AlumniHome({
  now,
  tz,
  greeting,
  detail,
  action,
  profile,
  data,
}: {
  now: number;
  tz: string;
  greeting: string;
  detail?: string;
  action: ReactNode;
  profile: AlumniProfileState | null;
  data: AlumniHomeData;
}) {
  return (
    <div className="alumni-home" data-onboarding={profile ? "" : undefined} style={TONES}>
      <BakerBanner now={now} greeting={greeting} detail={detail} action={action} />
      {profile && (
        <Card className="shrink-0">
          <AlumniProfileCard profile={profile} />
        </Card>
      )}
      <div className="alumni-home-columns">
        <div className="alumni-home-news">
          <ComingUp events={data.events} tz={tz} />
          {data.updates.length > 0 && <LatestUpdates updates={data.updates} tz={tz} />}
        </div>
        <LabPhotos photos={data.photos} />
      </div>
    </div>
  );
}
