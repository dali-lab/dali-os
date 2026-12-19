import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pipette } from "lucide-react";
import { playSfx } from "./sound";
import { ColorField } from "~/components/ui/ColorField";
import { SearchInput } from "~/components/ui/SearchInput";
import lockArt from "~/assets/alumni-lab/ui/lock.png";
import coinArt from "~/assets/alumni-lab/ui/icon-coin.png";
import hairIcon from "~/assets/alumni-lab/ui/icon-hair.png";
import topIcon from "~/assets/alumni-lab/ui/icon-top.png";
import accessoryIcon from "~/assets/alumni-lab/ui/icon-accessory.png";
import colorsIcon from "~/assets/alumni-lab/ui/icon-colors.png";
import arrowLeft from "~/assets/alumni-lab/ui/icon-arrow-left.png";
import arrowRight from "~/assets/alumni-lab/ui/icon-arrow-right.png";
import {
  SKIN_TONES,
  EYE_COLORS,
  HAIR_COLORS,
  HAIRSTYLES,
  OUTFITS,
  ITEMS,
  STORE,
  GROUP_LABELS,
  DEFAULT_AVATAR,
  unownedParts,
  buildAvatarSprite,
  avatarPaletteMap,
  swapPalette,
  SPRITE,
  IDLE_FRAME_MS,
  WALK_FRAME_MS,
  idleFrameIndex,
  walkFrameIndex,
  type AvatarAssets,
  type AvatarConfig,
  type Heading,
  type StoreEntry,
  type StoreKind,
} from "./pixel-avatar";

const HEX = /^#[0-9a-f]{6}$/i;

function SpritePreview({
  config,
  assets,
  width,
  facing = "down",
}: {
  config: AvatarConfig;
  assets: AvatarAssets;
  width: number;
  facing?: Heading;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    buildAvatarSprite(config, assets)
      .then((sprites) => {
        const canvas = ref.current;
        const ctx = canvas?.getContext("2d");
        if (cancelled || !canvas || !ctx) return;
        const paint = (img: HTMLCanvasElement, mirror = false) => {
          ctx.imageSmoothingEnabled = false;
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.save();
          if (mirror) {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          ctx.restore();
        };
        const mirror = facing === "left";
        const strip = facing === "down" ? sprites.frames : facing === "up" ? sprites.walkUp : sprites.walkSide;
        const frameAt = (now: number) =>
          facing === "down" ? idleFrameIndex(now) : walkFrameIndex(now, strip.length);
        paint(strip[0], mirror);
        const reducedMotion =
          typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reducedMotion) return;
        timer = setInterval(
          () => paint(strip[frameAt(performance.now())], mirror),
          facing === "down" ? IDLE_FRAME_MS : WALK_FRAME_MS,
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [config, assets, facing]);
  const height = Math.round((width * SPRITE.height) / SPRITE.width);
  return (
    <canvas
      ref={ref}
      width={SPRITE.width}
      height={SPRITE.height}
      style={{ width, height, imageRendering: "pixelated" }}
      aria-hidden
    />
  );
}

// A swatch from a sheet (a hairstyle or an item): its visible pixels,
// centered in a square and tinted with the chosen hair color.
function HairPreview({ src, size, hairColor }: { src: string; size: number; hairColor: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      const canvas = ref.current;
      if (cancelled || !canvas) return;
      const off = document.createElement("canvas");
      off.width = img.naturalWidth;
      off.height = img.naturalHeight;
      const octx = off.getContext("2d")!;
      octx.drawImage(img, 0, 0);
      const { data, width, height } = octx.getImageData(0, 0, off.width, off.height);
      let minX = width;
      let minY = height;
      let maxX = 0;
      let maxY = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (data[(y * width + x) * 4 + 3] > 0) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX < minX) return;
      const w = maxX - minX + 1;
      const h = maxY - minY + 1;
      const side = Math.max(w, h);
      canvas.width = side;
      canvas.height = side;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, minX - (side - w) / 2, minY - (side - h) / 2, side, side, 0, 0, side, side);
      const tinted = ctx.getImageData(0, 0, side, side);
      swapPalette(tinted.data, avatarPaletteMap({ ...DEFAULT_AVATAR, hairColor }));
      ctx.putImageData(tinted, 0, 0);
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src, hairColor]);
  return (
    <canvas ref={ref} style={{ width: size, height: size, imageRendering: "pixelated" }} aria-hidden />
  );
}

// Preset swatches plus a custom color well (the shared ColorField popover).
function ColorRow({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: { key: string; label: string; swatch: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const custom = HEX.test(value);
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="ag-choice-row" role="radiogroup" aria-label={legend}>
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={value === o.key}
            aria-label={o.label}
            title={o.label}
            className="ag-swatch"
            data-selected={value === o.key || undefined}
            style={{ background: o.swatch }}
            onClick={() => onChange(o.key)}
          />
        ))}
        <span
          className="ag-custom"
          data-selected={custom || undefined}
          style={custom ? { background: value } : undefined}
        >
          <ColorField
            value={custom ? value : (options.find((o) => o.key === value)?.swatch ?? "#888888")}
            onChange={onChange}
            label={`Custom ${legend.toLowerCase()}`}
            className="h-full w-full border-0"
            icon={<Pipette className="h-4 w-4" style={{ color: custom ? "#fff8e9" : "#3a2b1c" }} />}
          />
        </span>
      </div>
    </fieldset>
  );
}

function OutfitSwatch({ color }: { color: string | null }) {
  return <span className="ag-outfit-swatch" style={{ background: color ?? "#ffffff" }} aria-hidden />;
}

function PartPreview({
  entry,
  assets,
  hairColor,
}: {
  entry: { kind: StoreKind; key: string };
  assets: AvatarAssets;
  hairColor: string;
}) {
  if (entry.kind === "outfit") return <OutfitSwatch color={OUTFITS.find((o) => o.key === entry.key)?.color ?? null} />;
  const src =
    entry.kind === "hair"
      ? assets.hair[HAIRSTYLES.find((h) => h.key === entry.key)?.asset ?? ""]
      : assets.items?.[entry.key]?.front;
  if (!src) return <span className="ag-outfit-swatch" aria-hidden />;
  return <HairPreview src={src} size={44} hairColor={hairColor} />;
}

type Category = StoreKind | "colors";

export const CLOSET_SIZE = { width: 1400, height: 810 } as const;
export const STACKED_BELOW = 900;

// How much to zoom the fixed-size closet so it fills the window without
// stretching; small screens get the stacked layout at its natural size.
export function fitScale(viewWidth: number, viewHeight: number): number {
  if (viewWidth < STACKED_BELOW) return 1;
  const fit = Math.min((viewWidth - 160) / CLOSET_SIZE.width, (viewHeight - 48) / CLOSET_SIZE.height);
  return Math.max(0.55, Math.round(fit * 100) / 100);
}

function useFitScale() {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const update = () => setScale(fitScale(window.innerWidth, window.innerHeight));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return scale;
}

const PRESSABLE = ".ag-px-btn, .ag-px-square, .ag-closet-tab, .ag-px-arrow";
export const PRESS_MS = 160;

// Holds the pressed look long enough to see on a quick click.
function pressFor(target: EventTarget) {
  const el = target instanceof Element ? target.closest<HTMLElement>(PRESSABLE) : null;
  if (!el || (el as HTMLButtonElement).disabled) return;
  el.dataset.pressed = "";
  setTimeout(() => delete el.dataset.pressed, PRESS_MS);
}

export function brandTitle(title: string) {
  if (!title.startsWith("DALI")) return title;
  return (
    <>
      <span className="ag-dali">
        {[..."DALI"].map((ch, i) => (
          <span key={i} className="ag-dali-letter">
            {ch}
          </span>
        ))}
      </span>
      {title.slice(4)}
    </>
  );
}

const CATEGORIES: { key: Category; label: string; icon: string }[] = [
  { key: "colors", label: "Colors", icon: colorsIcon },
  { key: "hair", label: "Hair", icon: hairIcon },
  { key: "outfit", label: "Tops", icon: topIcon },
  { key: "item", label: "Accessories", icon: accessoryIcon },
];

const PAGE_SIZE = 20;

export function filterCards(cards: readonly Card[], group: string, query: string): Card[] {
  const q = query.trim().toLowerCase();
  return cards.filter(
    (c) => (group === "all" || !c.group || c.group === group) && (!q || c.label.toLowerCase().includes(q)),
  );
}

function groupsOf(cards: readonly Card[]): string[] {
  return [...new Set(cards.flatMap((c) => (c.group ? [c.group] : [])))];
}
const TURN: Heading[] = ["down", "right", "up", "left"];

type Card = { id: string; kind: StoreKind; key: string; label: string; price: number; group?: string };

function cardsFor(kind: StoreKind): Card[] {
  const options = kind === "hair" ? HAIRSTYLES : kind === "outfit" ? OUTFITS : ITEMS;
  return options.map((o) => ({ id: `${kind}:${o.key}`, kind, key: o.key, label: o.label, price: o.price, group: o.group }));
}

function wear(config: AvatarConfig, card: { kind: StoreKind; key: string }): AvatarConfig {
  if (card.kind === "hair") return { ...config, hairstyle: card.key };
  if (card.kind === "outfit") return { ...config, outfit: card.key };
  return { ...config, item: card.key };
}

function wearing(config: AvatarConfig, card: Card) {
  if (card.kind === "hair") return config.hairstyle === card.key;
  if (card.kind === "outfit") return (config.outfit ?? "dali") === card.key;
  return (config.item ?? "none") === card.key;
}

function Coins({ amount }: { amount: number }) {
  return (
    <span className="ag-coins ag-hud" aria-label={`${amount} coins`}>
      <img className="ag-px-icon" src={coinArt} alt="" />
      {amount}
    </span>
  );
}

function CardArt({ card, assets, hairColor }: { card: Card; assets: AvatarAssets; hairColor: string }) {
  if (card.kind === "item" && card.key === "none") {
    return (
      <span className="ag-none" aria-hidden>
        ✕
      </span>
    );
  }
  if (card.kind === "outfit") return <OutfitSwatch color={OUTFITS.find((o) => o.key === card.key)?.color ?? null} />;
  return <PartPreview entry={card} assets={assets} hairColor={hairColor} />;
}

function ItemCard({
  card,
  assets,
  hairColor,
  owned,
  equipped,
  selected,
  locked,
  onSelect,
}: {
  card: Card;
  assets: AvatarAssets;
  hairColor: string;
  owned: boolean;
  equipped: boolean;
  selected: boolean;
  locked: boolean;
  onSelect: () => void;
}) {
  const tag = equipped ? "Equipped" : card.price === 0 ? "Free" : owned ? "Owned" : null;
  return (
    <li>
      <button
        type="button"
        className="ag-item"
        data-sfx="select"
        title={card.label}
        data-selected={selected || undefined}
        data-locked={locked || undefined}
        disabled={locked}
        aria-pressed={selected}
        aria-label={locked ? `${card.label} is locked` : card.label}
        onClick={onSelect}
      >
        <span className="ag-item-art">
          <CardArt card={card} assets={assets} hairColor={hairColor} />
          {locked ? <img className="ag-lock ag-item-lock" src={lockArt} alt="" /> : null}
        </span>
        <span className="ag-item-price" data-kind={tag ? tag.toLowerCase() : locked ? "locked" : "price"}>
          {tag ?? (
            <>
              <img className="ag-px-icon" src={coinArt} alt="" />
              {card.price}
            </>
          )}
        </span>
      </button>
    </li>
  );
}

export function AvatarCreator({
  initial,
  assets,
  saving,
  error,
  coins,
  owned,
  buying = null,
  title,
  exit,
  onBuy,
  onSave,
}: {
  initial?: AvatarConfig | null;
  assets: AvatarAssets;
  saving: boolean;
  error?: string | null;
  coins: number;
  owned: readonly string[];
  buying?: string | null;
  title?: string;
  exit?: ReactNode;
  onBuy: (entry: StoreEntry) => void;
  onSave: (config: AvatarConfig) => void;
}) {
  const [config, setConfig] = useState<AvatarConfig>({ ...DEFAULT_AVATAR, ...initial });
  const [category, setCategory] = useState<Category>("colors");
  const [page, setPage] = useState(0);
  const [group, setGroup] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [facing, setFacing] = useState<Heading>("down");
  const [equipAfterBuy, setEquipAfterBuy] = useState<string | null>(null);
  const scale = useFitScale();
  const set = (patch: Partial<AvatarConfig>) => setConfig((c) => ({ ...c, ...patch }));
  const canShop = Boolean(initial);
  const isOwned = (card: Card) => card.price === 0 || owned.includes(card.id);

  const all = category === "colors" ? [] : cardsFor(category);
  const groups = groupsOf(all);
  const cards = filterCards(all, group, query);
  const pages = Math.max(1, Math.ceil(cards.length / PAGE_SIZE));
  const shown = cards.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const selected = selectedId ? (STORE_CARDS.find((c) => c.id === selectedId) ?? null) : null;
  const preview = selected ? wear(config, selected) : config;
  const unowned = unownedParts(config, owned);

  useEffect(() => {
    if (!equipAfterBuy || !owned.includes(equipAfterBuy)) return;
    const card = STORE_CARDS.find((c) => c.id === equipAfterBuy);
    if (card) setConfig((c) => wear(c, card));
    setEquipAfterBuy(null);
    playSfx("coin");
  }, [owned, equipAfterBuy]);
  useEffect(() => {
    if (error) playSfx("error");
  }, [error]);

  const pick = (next: Category) => {
    setCategory(next);
    setPage(0);
    setGroup("all");
    setQuery("");
  };
  const categoryLabel = CATEGORIES.find((c) => c.key === category)?.label ?? "";
  const turn = (step: number) => setFacing((f) => TURN[(TURN.indexOf(f) + step + TURN.length) % TURN.length]);
  const buy = (card: Card) => {
    const entry = STORE.find((e) => e.id === card.id);
    if (!entry) return;
    setEquipAfterBuy(card.id);
    onBuy(entry);
  };

  return (
    <div className="ag-closet" style={{ zoom: scale }} onPointerDown={(e) => pressFor(e.target)} onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") pressFor(e.target);
      }}>
      <header className="ag-closet-bar">
        {exit}
        {title ? <h1>{brandTitle(title)}</h1> : null}
        {canShop ? <Coins amount={coins} /> : null}
      </header>

      <nav className="ag-closet-nav" aria-label="Categories">
        {CATEGORIES.map((c) => (
          <button
            key={c.key}
            type="button"
            className="ag-closet-tab"
            data-selected={category === c.key || undefined}
            aria-pressed={category === c.key}
            onClick={() => pick(c.key)}
          >
            <img className="ag-px-icon ag-px-icon-lg" src={c.icon} alt="" />
            {c.label}
          </button>
        ))}
      </nav>

      <section className="ag-closet-shelf ag-px-panel" aria-label={CATEGORIES.find((c) => c.key === category)?.label}>
        {!canShop && category !== "colors" ? (
          <p className="ag-closet-note">The store opens in the lab. Answer Tim's questions to earn coins.</p>
        ) : null}
        {category === "colors" ? (
          <div className="ag-closet-colors">
            <ColorRow
              legend="Skin color"
              options={SKIN_TONES.map((s) => ({ key: s.key, label: s.label, swatch: s.base }))}
              value={config.skinTone}
              onChange={(skinTone) => set({ skinTone })}
            />
            <ColorRow
              legend="Eye color"
              options={EYE_COLORS.map((e) => ({ key: e.key, label: e.label, swatch: e.light }))}
              value={config.eyeColor}
              onChange={(eyeColor) => set({ eyeColor })}
            />
            <ColorRow
              legend="Hair color"
              options={HAIR_COLORS.map((h) => ({ key: h.key, label: h.label, swatch: h.base }))}
              value={config.hairColor}
              onChange={(hairColor) => set({ hairColor })}
            />
          </div>
        ) : (
          <>
            <div className="ag-shelf-tools">
              <SearchInput
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder={`Search ${categoryLabel.toLowerCase()}`}
                aria-label={`Search ${categoryLabel.toLowerCase()}`}
                containerClassName="ag-shelf-search"
              />
              <div className="ag-shelf-filters" role="group" aria-label={`${categoryLabel} filters`}>
                {["all", ...groups].map((g) => (
                  <button
                    key={g}
                    type="button"
                    className="ag-filter"
                    aria-pressed={group === g}
                    data-selected={group === g || undefined}
                    onClick={() => {
                      setGroup(g);
                      setPage(0);
                    }}
                  >
                    {g === "all" ? "All" : (GROUP_LABELS[g] ?? g)}
                  </button>
                ))}
              </div>
            </div>
            {cards.length === 0 ? (
              <p className="ag-closet-note">
                No {categoryLabel.toLowerCase()} match{query.trim() ? ` "${query.trim()}"` : ""}.
              </p>
            ) : null}
            <ul className="ag-closet-items">
              {shown.map((card) => (
                <ItemCard
                  key={card.id}
                  card={card}
                  assets={assets}
                  hairColor={config.hairColor}
                  owned={isOwned(card)}
                  equipped={wearing(config, card)}
                  selected={selectedId === card.id}
                  locked={!canShop && !isOwned(card)}
                  onSelect={() => setSelectedId(card.id)}
                />
              ))}
            </ul>
            {pages > 1 ? (
              <div className="ag-closet-pager">
                <button
                  type="button"
                  className="ag-px-square"
                  aria-label="Previous page"
                  disabled={page === 0}
                  onClick={() => setPage((p) => p - 1)}
                >
                  <img className="ag-px-icon" src={arrowLeft} alt="" />
                </button>
                <span>
                  Page {page + 1} / {pages}
                </span>
                <button
                  type="button"
                  className="ag-px-square"
                  aria-label="Next page"
                  disabled={page === pages - 1}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <img className="ag-px-icon" src={arrowRight} alt="" />
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <aside className="ag-closet-detail ag-px-panel" aria-label="Preview">
        <div className="ag-closet-stage">
          <button type="button" className="ag-px-arrow" aria-label="Turn left" onClick={() => turn(-1)}>
            <img className="ag-px-icon" src={arrowLeft} alt="" />
          </button>
          <SpritePreview config={preview} assets={assets} width={280} facing={facing} />
          <button type="button" className="ag-px-arrow" aria-label="Turn right" onClick={() => turn(1)}>
            <img className="ag-px-icon" src={arrowRight} alt="" />
          </button>
        </div>
        {selected ? <h2 className="ag-closet-title">{selected.label}</h2> : null}
        {selected?.kind === "hair" ? (
          <ColorRow
            legend="Hair color"
            options={HAIR_COLORS.map((h) => ({ key: h.key, label: h.label, swatch: h.base }))}
            value={config.hairColor}
            onChange={(hairColor) => set({ hairColor })}
          />
        ) : null}
        {selected ? (
          <div className="ag-closet-actions">
            <button
              type="button"
              className="ag-px-btn ag-px-green"
              data-sfx="equip"
              disabled={!isOwned(selected) || wearing(config, selected)}
              onClick={() => setConfig((c) => wear(c, selected))}
            >
              {wearing(config, selected) ? "Equipped" : "Equip"}
            </button>
            {canShop && !isOwned(selected) ? (
              <button
                type="button"
                className="ag-px-btn ag-px-cream"
                data-sfx="none"
                disabled={coins < selected.price || buying !== null}
                onClick={() => buy(selected)}
                aria-label={`Buy ${selected.label} for ${selected.price} coins`}
              >
                <img className="ag-px-icon" src={coinArt} alt="" />
                {buying === selected.id ? "..." : `Buy ${selected.price}`}
              </button>
            ) : null}
          </div>
        ) : null}
        {selected && canShop && !isOwned(selected) && coins < selected.price ? (
          <p className="ag-closet-note">You need {selected.price - coins} more coins. Answer Tim's questions to earn them.</p>
        ) : null}
        <div className="ag-closet-save">
          {unowned.length > 0 ? (
            <p className="ag-error">
              Buy {unowned.map((id) => STORE.find((e) => e.id === id)?.label).join(" and ")} in the store to keep it.
            </p>
          ) : null}
          {error ? <p className="ag-error">{error}</p> : null}
          <button
            type="button"
            className="ag-px-btn ag-px-coral"
            data-sfx="save"
            onClick={() => onSave(config)}
            disabled={saving || unowned.length > 0}
          >
            {saving ? "Saving..." : initial ? "Save changes" : "That's me!"}
          </button>
        </div>
      </aside>
    </div>
  );
}

const STORE_CARDS: Card[] = [...cardsFor("hair"), ...cardsFor("outfit"), ...cardsFor("item")];
