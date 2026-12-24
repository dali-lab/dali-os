import { CheckGlyph, IconBadge, Tile } from "../parts";

function BellCheckArt() {
  return (
    <Tile art="bell-check">
      <svg viewBox="0 0 30 32" fill="none" className="h-8 w-[30px] text-os-container-hi">
        <path d="M15 2a9 9 0 0 0-9 9v6l-3 5h24l-3-5v-6a9 9 0 0 0-9-9z" fill="currentColor" />
        <path d="M11 25a4 4 0 0 0 8 0" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <IconBadge icon={<CheckGlyph />} />
    </Tile>
  );
}

function InboxTrayArt() {
  return (
    <Tile art="inbox-tray">
      <svg viewBox="0 0 52 36" fill="none" className="h-9 w-[52px] text-os-container-hi">
        <rect x="16" y="2" width="20" height="14" rx="2" className="fill-os-accent" />
        <path d="M16 4l10 7 10-7" className="stroke-background" strokeWidth="1.8" strokeLinejoin="round" opacity="0.7" />
        <path d="M4 18l6-8h6M48 18l-6-8h-6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M4 18h12l3 5h14l3-5h12v12a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V18z" fill="currentColor" />
      </svg>
    </Tile>
  );
}

function PaperPlaneArt() {
  return (
    <Tile art="paper-plane">
      <svg viewBox="0 0 70 36" fill="none" className="h-9 w-[70px] text-os-container-hi">
        <path d="M4 30c10-2 18-8 26-14" className="stroke-os-accent" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="3 4" />
        <path d="M36 14L66 3 58 31l-9-9-13-8z" fill="currentColor" />
        <path d="M49 22l17-19" className="stroke-background" strokeWidth="1.8" opacity="0.7" />
      </svg>
    </Tile>
  );
}

function ChatPlusArt() {
  return (
    <Tile art="chat-plus">
      <svg viewBox="0 0 44 34" fill="none" className="h-[34px] w-11 text-os-container-hi">
        <path d="M6 2h32a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H18l-8 6v-6H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4z" fill="currentColor" />
        <rect x="9" y="9" width="20" height="3" rx="1.5" className="fill-background" opacity="0.7" />
        <rect x="9" y="15" width="13" height="3" rx="1.5" className="fill-background" opacity="0.7" />
      </svg>
      <IconBadge
        icon={
          <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
            <path d="M6 2.5v7M2.5 6h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        }
      />
    </Tile>
  );
}

function AnswerCardArt() {
  return (
    <Tile art="answer-card" wide>
      <div className="flex flex-col gap-[5px]">
        <div className="flex w-[92px] flex-col gap-1 rounded-b-md rounded-tl-md rounded-tr-md rounded-bl-[2px] bg-muted px-2 py-1.5">
          <div className="h-[3px] w-[58px] rounded-[2px] bg-os-container-hi" />
          <div className="h-[3px] w-10 rounded-[2px] bg-os-container-hi" />
        </div>
        <div className="flex gap-1">
          <div className="h-[7px] w-4 rounded bg-os-accent" />
          <div className="h-[7px] w-4 rounded bg-os-accent" />
          <div className="h-[7px] w-4 rounded border-[1.5px] border-border" />
        </div>
      </div>
    </Tile>
  );
}

export const messagesArt = {
  "bell-check": BellCheckArt,
  "inbox-tray": InboxTrayArt,
  "paper-plane": PaperPlaneArt,
  "chat-plus": ChatPlusArt,
  "answer-card": AnswerCardArt,
};
