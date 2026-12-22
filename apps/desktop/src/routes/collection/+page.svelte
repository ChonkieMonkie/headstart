<!--
  Headstart, a study companion that helps you get started, stay focused and keep going.
  Copyright (C) 2026  ChonkieMonkie

  This program is free software: you can redistribute it and/or modify
  it under the terms of the GNU General Public License as published by
  the Free Software Foundation, either version 3 of the License, or
  (at your option) any later version.

  This program is distributed in the hope that it will be useful,
  but WITHOUT ANY WARRANTY; without even the implied warranty of
  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
  GNU General Public License for more details.

  You should have received a copy of the GNU General Public License
  along with this program.  If not, see <https://www.gnu.org/licenses/>.
-->

<!--
  Collection: the wardrobe (dress up the mascot, browse every item it can wear and
  craft missing ones with Insight), the sets and the plaque wall.
-->
<script lang="ts">
  import { ITEM_RARITIES, type Item, MASCOTS, type Slot, SLOTS } from "@headstart/content";
  import { craftBlocker, itemFits } from "@headstart/core";
  import {
    itemPreview,
    lookFor,
    Mascot,
    MASCOT_NAMES,
    MASCOT_SPECIES,
    MASCOT_TINTS,
    type Mood,
    previewSpecies,
    rarityColors,
    InsightIcon,
    COVERS,
    coverStage,
    itemsToNextStage,
    renderCover,
  } from "@headstart/ui";
  import BuddyPicker from "#lib/components/BuddyPicker.svelte";
  import { page } from "$app/state";
  import LazyMascot from "#lib/components/LazyMascot.svelte";
  import PlaqueWall from "#lib/components/PlaqueWall.svelte";
  import Select from "#lib/components/Select.svelte";
  import { useApp } from "#lib/context.ts";

  const { study } = useApp();

  const TABS = [
    ["wardrobe", "Wardrobe"],
    ["sets", "Sets"],
    ["plaques", "Plaques"],
  ] as const;
  type Tab = (typeof TABS)[number][0];

  const SLOT_INFO: Record<Slot, { title: string; plural: string; note: string }> = {
    skin: { title: "Skin", plural: "Skins", note: "Each mascot has its own skins. Legendary ones are animated." },
    head: { title: "Head", plural: "Head", note: "Hats and headwear" },
    face: { title: "Face", plural: "Face", note: "Glasses and the like" },
    outfit: { title: "Outfit", plural: "Outfit", note: "Scarves, ties, medals, hoodies and capes" },
    held: { title: "Held item", plural: "Held", note: "Study gear in the right hand" },
    aura: { title: "Aura", plural: "Aura", note: "Effects around the mascot" },
    background: { title: "Background", plural: "Backgrounds", note: "Behind your buddy. Each set gives one when it is finished." },
  };
  const RARITY_LABEL = { common: "Common", uncommon: "Uncommon", rare: "Rare", epic: "Epic", legendary: "Legendary", exotic: "Exotic" };
  /** Insight to craft an item. Exotic items are never crafted, so they have no price. */
  const craftCost = (item: Item) => (item.rarity === "exotic" ? 0 : study.context.crates.craftCost[item.rarity]);
  const TRY_MOODS: Mood[] = ["idle", "focus", "celebrate", "sleepy", "welcome"];

  // "See your wall" links here with ?tab=plaques.
  const asked = page.url.searchParams.get("tab");
  let tab = $state<Tab>(TABS.some(([id]) => id === asked) ? (asked as Tab) : "wardrobe");
  let mood = $state<Mood>("idle");
  let slotFilter = $state<Slot | "all">("all");
  /** What the wardrobe shows: what you have (the default), everything, or only what is missing. */
  let found = $state<"found" | "all" | "missing">("found");
  let sortBy = $state<"rarity" | "name" | "recent">("rarity");
  let selectedId = $state<string | null>(null);
  let message = $state<string | null>(null);

  const mascot = $derived(study.buddy.mascot);
  const equipped = $derived(mascot ? study.buddy.equippedOf(mascot) : {});
  const stardust = $derived(study.summary?.stardust ?? 0);

  /** The catalogue once per change, not once per card (it filters about 1,000 items). */
  const catalog = $derived(study.rewards.catalog);
  const sorted = $derived(
    [...catalog].sort(
      (a, b) =>
        SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) ||
        ITEM_RARITIES.indexOf(a.rarity) - ITEM_RARITIES.indexOf(b.rarity) ||
        a.name.localeCompare(b.name),
    ),
  );
  /** Items the chosen mascot can wear. Retired items stay hidden until found; backgrounds always show. */
  const wearableItems = $derived(
    sorted.filter(
      (item) =>
        (!mascot || itemFits(item, mascot)) &&
        (item.dropsFromCrates !== false || item.slot === "background" || study.rewards.owned(item.id) > 0),
    ),
  );
  /** How many the user has per slot, for the slot menu. */
  const ownedCount = $derived.by(() => {
    const counts = new Map<Slot | "all", number>([["all", 0]]);
    for (const item of wearableItems) {
      if (study.rewards.owned(item.id) === 0) continue;
      counts.set(item.slot, (counts.get(item.slot) ?? 0) + 1);
      counts.set("all", (counts.get("all") ?? 0) + 1);
    }
    return counts;
  });
  const shown = $derived(
    wearableItems.filter((item) => {
      if (slotFilter !== "all" && item.slot !== slotFilter) return false;
      const owned = study.rewards.owned(item.id) > 0;
      if (found === "found") return owned;
      if (found === "missing") return !owned;
      return true;
    }),
  );
  const selected = $derived(study.rewards.item(selectedId));

  /**
   * Colourways of one design share a card: the same shape in the same slot and
   * rarity. Skins and backgrounds are each their own design.
   */
  const designKey = (item: Item) =>
    item.slot === "skin" || item.slot === "background" || !("shape" in item.art)
      ? item.id
      : `${item.slot}:${item.art.shape}:${item.rarity}`;
  /** Every colourway of each design in the catalogue, in catalogue order. */
  const colourways = $derived.by(() => {
    const map = new Map<string, Item[]>();
    for (const item of sorted) {
      const key = designKey(item);
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
    return map;
  });
  /** Whether the mascot wears this item now (a starter skin counts when no skin is picked). */
  const isWorn = (item: Item) =>
    equipped[item.slot] === item.id || (item.slot === "skin" && !equipped.skin && item.starter === true);
  const foundAt = (item: Item) => study.state?.foundAt.get(item.id) ?? -1;
  const SORTS = {
    rarity: (a: Item, b: Item) =>
      ITEM_RARITIES.indexOf(b.rarity) - ITEM_RARITIES.indexOf(a.rarity) || a.name.localeCompare(b.name),
    name: (a: Item, b: Item) => a.name.localeCompare(b.name),
    recent: (a: Item, b: Item) => foundAt(b) - foundAt(a) || a.name.localeCompare(b.name),
  };
  /**
   * The cards to show: one per design among the shown items, led by the worn
   * colourway, else a found one. Sorted by the lead.
   */
  const cards = $derived.by(() => {
    const seen = new Map<string, Item[]>();
    for (const item of shown) {
      const key = designKey(item);
      const list = seen.get(key);
      if (list) list.push(item);
      else seen.set(key, [item]);
    }
    return [...seen]
      .map(([key, items]) => {
        const lead = items.find(isWorn) ?? items.find((i) => study.rewards.owned(i.id) > 0) ?? (items[0] as Item);
        const all = colourways.get(key) ?? items;
        return { key, lead, all, worn: all.some(isWorn) };
      })
      .sort((a, b) => SORTS[sortBy](a.lead, b.lead));
  });
  const selectedWays = $derived(selected ? (colourways.get(designKey(selected)) ?? [selected]) : []);
  const colourOf = (item: Item) => ("colors" in item.art ? (item.art.colors[0] ?? "#C9CED8") : (item.art as { body: string }).body);
  const backgroundOf = (setId: string) => catalog.find((i) => i.slot === "background" && i.set === setId) ?? null;

  function fitsLabel(item: Item): string | null {
    if (!item.fits) return null;
    if (item.fits.length === 1) return `${MASCOT_NAMES[item.fits[0] ?? "maple"]} only`;
    return `${item.fits.map((m) => MASCOT_NAMES[m]).join(" and ")} only`;
  }

  function preview(item: Item) {
    return itemPreview(item, previewSpecies(item, mascot ?? "maple"), catalog);
  }

  async function equip(slot: Slot, itemId: string | null): Promise<void> {
    if (!mascot) return;
    message = await study.buddy.equip(mascot, slot, itemId);
  }

  /** The outfit with one slot empty, for the None card. */
  function without(slot: Slot): Partial<Record<Slot, string>> {
    const rest = { ...equipped };
    delete rest[slot];
    return rest;
  }

  /** A click on a card shows it in the detail, and puts on an item you have. */
  function pick(item: Item): void {
    selectedId = item.id;
    if (study.rewards.owned(item.id) > 0 && mascot && itemFits(item, mascot) && !isWorn(item)) equip(item.slot, item.id);
  }

  const SLOT_EMPTY: Record<Slot, string> = {
    skin: "No other skins yet",
    head: "No hats yet",
    face: "No glasses yet",
    outfit: "No outfits yet",
    held: "Nothing to hold yet",
    aura: "No auras yet",
    background: "No backgrounds yet",
  };
  const waiting = $derived(study.summary?.cratesWaiting ?? 0);

  async function craft(item: Item): Promise<void> {
    const reason = await study.rewards.craft(item.id);
    message = reason ?? `${item.name} crafted for ${craftCost(item)} Insight.`;
  }

  function onTabKey(event: KeyboardEvent, index: number): void {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const next = (index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
    tab = TABS[next]?.[0] ?? "wardrobe";
    document.getElementById(`tab-${tab}`)?.focus();
  }
</script>

<header class="top">
  <div>
    <p class="eyebrow">Everything you have earned by studying</p>
    <h1>Collection</h1>
  </div>
  <div class="pills">
    <span class="pill">{study.rewards.collection.owned} of {study.rewards.collection.total} items</span>
    <span class="pill">{stardust} <InsightIcon size={14} /> Insight</span>
  </div>
</header>

<div class="tabs" role="tablist" aria-label="Collection">
  {#each TABS as [id, label], i (id)}
    <button
      type="button"
      role="tab"
      id="tab-{id}"
      aria-selected={tab === id}
      aria-controls="panel-{id}"
      tabindex={tab === id ? 0 : -1}
      onclick={() => (tab = id)}
      onkeydown={(e) => onTabKey(e, i)}
    >
      {label}
    </button>
  {/each}
</div>

{#if message}
  <p class="notice" role="status">
    {message}
    <button type="button" class="link" onclick={() => (message = null)}>Dismiss</button>
  </p>
{/if}

{#if tab === "wardrobe"}
  <div class="wardrobe" role="tabpanel" id="panel-wardrobe" aria-labelledby="tab-wardrobe">
    {#if !mascot || !study.buddy.look}
      <BuddyPicker {study} />
    {:else}
      <section class="card stagebox" aria-label="{MASCOT_NAMES[mascot]} preview">
        <div class="preview" style:background={MASCOT_TINTS[mascot]}>
          <Mascot look={study.buddy.look} {mood} size={220} />
        </div>
        <div class="group">
          <h2>Mascot</h2>
          <div class="chips">
            {#each MASCOTS as m (m)}
              <button type="button" class="chip" aria-pressed={m === mascot} onclick={() => study.buddy.chooseMascot(m)}>
                {MASCOT_NAMES[m]} <span class="muted">the {MASCOT_SPECIES[m]}</span>
              </button>
            {/each}
          </div>
          <p class="note">Each mascot keeps its own outfit, so switching back brings it all back.</p>
        </div>
        <div class="group">
          <h2>Try a mood</h2>
          <div class="chips">
            {#each TRY_MOODS as m (m)}
              <button type="button" class="chip" aria-pressed={m === mood} onclick={() => (mood = m)}>
                {m[0]?.toUpperCase()}{m.slice(1)}
              </button>
            {/each}
          </div>
        </div>
      </section>

      <div class="closet">
        <div class="slot-menu" role="group" aria-label="Slot">
          {#each [["all", "All"], ...SLOTS.map((slot) => [slot, SLOT_INFO[slot].plural])] as [id, name] (id)}
            {@const n = ownedCount.get(id as Slot | "all") ?? 0}
            <button
              type="button"
              class="slot-tab"
              class:empty={n === 0}
              aria-pressed={slotFilter === id}
              onclick={() => {
                slotFilter = id as Slot | "all";
                selectedId = null;
              }}
            >
              {name} <span class="slot-count" role="img" aria-label="{n} found">{n}</span>
            </button>
          {/each}
        </div>

        <div class="toolbar">
          <span class="label" id="show-label">Show</span>
          <div class="segments" role="group" aria-labelledby="show-label">
            {#each [["found", "What I have"], ["all", "Everything"], ["missing", "Not found yet"]] as const as [value, name] (value)}
              <button type="button" class="segment" aria-pressed={found === value} onclick={() => (found = value)}>{name}</button>
            {/each}
          </div>
          <span class="sort">
            <span class="label" id="sort-label">Sort</span>
            <Select
              bind:value={sortBy}
              id="sort-select"
              label="Sort"
              groups={[{ label: "", options: [
                { value: "rarity", label: "Rarest first" },
                { value: "name", label: "Name" },
                { value: "recent", label: "Recently found" },
              ] }]}
            />
          </span>
        </div>

        <div class="browse">
          {#if cards.length === 0}
            <div class="card empty-slot">
              <h2>
                {#if found === "missing"}You have found them all{:else if slotFilter === "all"}Nothing here yet{:else}{SLOT_EMPTY[slotFilter]}{/if}
              </h2>
              <p class="note">
                {#if found === "missing"}
                  Every item {MASCOT_NAMES[mascot]} can wear here is in your collection.
                {:else if slotFilter === "background"}
                  Each set gives its background when it is finished.
                {:else}
                  Items come from crates, which you earn by studying.{waiting > 0 ? ` You have ${waiting} waiting.` : ""}
                {/if}
              </p>
              <div class="chips">
                {#if waiting > 0 && found !== "missing"}<a class="primary as-link" href="/crates">Open your crates</a>{/if}
                {#if found !== "all"}<button type="button" class="chip" onclick={() => (found = "all")}>Show everything</button>{/if}
              </div>
            </div>
          {:else}
            <ul class="grid" aria-label="Items">
              {#if slotFilter !== "all" && slotFilter !== "skin" && found !== "missing"}
                <li>
                  <button
                    type="button"
                    class="item none"
                    class:worn={!equipped[slotFilter]}
                    aria-pressed={!equipped[slotFilter]}
                    onclick={() => equip(slotFilter as Slot, null)}
                  >
                    {#if !equipped[slotFilter]}<span class="wearing">Wearing</span>{/if}
                    <span class="thumb none-thumb"><LazyMascot look={lookFor(mascot, without(slotFilter), catalog)} size={96} /></span>
                    <span class="item-name">None</span>
                    <span class="item-rarity muted">Take it off</span>
                    <span class="ways" aria-hidden="true"></span>
                  </button>
                </li>
              {/if}
              {#each cards as card (card.key)}
                {@const item = card.lead}
                {@const owned = study.rewards.owned(item.id) > 0}
                <li>
                  <button
                    type="button"
                    class="item"
                    class:exotic={item.rarity === "exotic"}
                    class:worn={card.worn}
                    class:picked={card.all.some((i) => i.id === selectedId)}
                    aria-pressed={card.worn}
                    aria-label="{item.name}, {RARITY_LABEL[item.rarity]}{owned ? "" : ", not found yet"}{card.worn ? ", wearing" : ""}"
                    style:border-bottom-color={rarityColors[item.rarity].dot}
                    onclick={() => pick(item)}
                  >
                    {#if card.worn}<span class="wearing" aria-hidden="true">Wearing</span>{/if}
                    <span class="thumb" style:background={owned ? MASCOT_TINTS[previewSpecies(item, mascot)] : "var(--hs-neutral-soft)"}>
                      <LazyMascot look={preview(item)} size={96} grey={!owned} />
                    </span>
                    <span class="item-name" title={item.name}>{item.name}</span>
                    <span class="item-rarity" style:color={rarityColors[item.rarity].fg}>
                      {RARITY_LABEL[item.rarity]}{owned ? "" : " · not found"}
                    </span>
                    {#if card.all.length > 1}
                      {@const got = card.all.filter((i) => study.rewards.owned(i.id) > 0).length}
                      <span class="ways" aria-hidden="true" title="{got} of {card.all.length} colourways found">
                        {#each card.all as way (way.id)}
                          <span class="way" class:got={study.rewards.owned(way.id) > 0} style:--way={colourOf(way)}></span>
                        {/each}
                      </span>
                    {:else}
                      <span class="ways" aria-hidden="true"></span>
                    {/if}
                  </button>
                </li>
              {/each}
            </ul>
          {/if}

        {#if selected}
          {@const owned = study.rewards.owned(selected.id) > 0}
          {@const blocker = craftBlocker(selected, stardust, study.state?.inventory ?? new Map(), study.context.crates)}
          {@const set = study.rewards.setOf(selected)}
          <aside class="card detail" aria-label="{selected.name}">
            <div class="detail-art" style:background={MASCOT_TINTS[previewSpecies(selected, mascot ?? "maple")]}>
              <Mascot look={preview(selected)} size={200} grey={!owned} />
            </div>
            <div class="tags">
              <span class="rarity" style:color={rarityColors[selected.rarity].fg} style:background={rarityColors[selected.rarity].bg}>
                {RARITY_LABEL[selected.rarity]}
              </span>
              <span class="tag">{SLOT_INFO[selected.slot].title}</span>
              {#if fitsLabel(selected)}<span class="tag only">{fitsLabel(selected)}</span>{/if}
              {#if selected.animated}<span class="tag">Animated</span>{/if}
            </div>
            <h2>{selected.name}</h2>
            {#if selected.description}<p class="note">{selected.description}</p>{/if}
            {#if selectedWays.length > 1}
              <div class="chips" role="group" aria-label="Colourways">
                {#each selectedWays as way (way.id)}
                  <button
                    type="button"
                    class="chip way-chip"
                    aria-pressed={way.id === selected.id}
                    onclick={() => (selectedId = way.id)}
                  >
                    <span class="way" class:got={study.rewards.owned(way.id) > 0} style:--way={colourOf(way)} aria-hidden="true"></span>
                    {way.name}
                  </button>
                {/each}
              </div>
            {/if}
            {#if set}<p class="note">Part of the <b>{set.set.name}</b> set, {set.owned} of {set.total} found.</p>{/if}
            {#if owned}
              <p class="have">In your collection</p>
              {#if mascot && itemFits(selected, mascot)}
                {#if isWorn(selected)}
                  <p class="note">{MASCOT_NAMES[mascot]} is wearing it.</p>
                  {#if selected.slot !== "skin"}
                    <button type="button" class="secondary" onclick={() => equip(selected.slot, null)}>Take it off</button>
                  {/if}
                {:else}
                  <button type="button" class="primary" onclick={() => equip(selected.slot, selected.id)}>
                    Put it on {MASCOT_NAMES[mascot]}
                  </button>
                {/if}
              {/if}
            {:else if selected.slot === "background"}
              <p class="note">Given for finishing its set. It is never in crates and cannot be crafted.</p>
            {:else if selected.grantOnly}
              <p class="note">Exotic items are never in crates. They are only given, one by one.</p>
            {:else if selected.craftable === false || selected.season}
              <p class="note">Only found in crates. It cannot be crafted.</p>
            {:else}
              <button type="button" class="primary" disabled={blocker !== null} onclick={() => craft(selected)}>
                Craft for {craftCost(selected)} <InsightIcon size={16} label="Insight" />
              </button>
              {#if blocker}<p class="note">{blocker}.</p>{/if}
            {/if}
          </aside>
        {/if}
        </div>
      </div>
    {/if}
  </div>
{:else if tab === "sets"}
  <div class="sets" role="tabpanel" id="panel-sets" aria-labelledby="tab-sets">
    {#each study.rewards.sets as progress (progress.set.id)}
      {@const members = sorted.filter((i) => i.set === progress.set.id && i.slot !== "background")}
      {@const reward = backgroundOf(progress.set.id)}
      {@const foundNames = members.filter((i) => study.rewards.owned(i.id) > 0).map((i) => i.name)}
      {@const stage = coverStage(progress.owned, progress.total)}
      {@const cover = COVERS[progress.set.id]}
      {@const toNext = itemsToNextStage(progress.owned, progress.total)}
      <article class="card set" class:complete={stage === 5}>
        <div class="set-art" style:background={progress.set.tint}>
          {#if cover}
            <svg viewBox="0 0 320 180" role="img" aria-label="{progress.set.name} cover, stage {stage} of 5">
              {@html renderCover(progress.set.id, stage)}
            </svg>
          {/if}
          <span class="count">{progress.owned} of {progress.total}</span>
        </div>
        <div class="set-head">
          <h2>{progress.set.name}</h2>
          {#if stage === 5}<span class="done-tag">Complete</span>{/if}
        </div>
        <div
          class="bar"
          role="progressbar"
          aria-label="{progress.set.name} set"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.owned}
        >
          <div style:width="{(progress.owned / progress.total) * 100}%" style:background={progress.set.color}></div>
        </div>
        <p class="next">
          {#if stage === 5}
            Complete. {reward ? `The ${reward.name} background is yours.` : ""}
          {:else if cover}
            {toNext} more and {cover.labels[stage]}.
          {/if}
        </p>
        <p class="note">{progress.set.description}</p>
        <p class="members">
          {[...foundNames, `${members.length - foundNames.length} more to find`].join(" · ")}
        </p>
        {#if reward}
          {@const have = study.rewards.owned(reward.id) > 0}
          <div class="reward">
            <span class="reward-art"><LazyMascot look={preview(reward)} size={56} grey={!have} /></span>
            <p class="note">
              {have ? "Finished: " : "Finish it for "}<b>{reward.name}</b>, a background behind your buddy, and its plaque.
            </p>
          </div>
        {/if}
      </article>
    {/each}
  </div>
{:else}
  <PlaqueWall {study} />
{/if}

<style>
  /* Always there, empty for a single colourway, so every card is as tall. */
  .ways {
    display: flex;
    gap: 4px;
    justify-content: center;
    min-height: 10px;
  }

  .way {
    width: 10px;
    height: 10px;
    border-radius: 999px;
    box-shadow: inset 0 0 0 1.5px var(--hs-line-strong, #b8bfcf);
  }

  .way.got {
    background: var(--way);
    box-shadow: inset 0 0 0 1.5px rgba(42, 31, 45, 0.35);
  }

  .way-chip {
    gap: 6px;
  }

  .reward {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 6px;
  }

  .reward-art {
    flex: 0 0 auto;
    overflow: hidden;
    border-radius: 10px;
  }

  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-end;
    gap: 14px;
    margin-bottom: 18px;
  }

  .eyebrow {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: var(--hs-ink-subtle);
  }

  h1 {
    margin: 0;
    font-family: var(--hs-font-display);
    font-weight: 600;
    font-size: 2.1rem;
  }

  h2 {
    margin: 0;
    font-family: var(--hs-font-display);
    font-weight: 600;
    font-size: 1.15rem;
  }

  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 8px 12px;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface);
    font-size: 13px;
    font-weight: 800;
  }

  .tabs {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 18px;
    padding: 5px;
    border-radius: 14px;
    background: var(--hs-tabs);
  }

  .tabs button {
    min-height: 40px;
    padding: 0 18px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    font: inherit;
    font-weight: 800;
    color: var(--hs-ink-muted);
    cursor: pointer;
  }

  .tabs button[aria-selected="true"] {
    background: var(--hs-surface);
    color: var(--hs-ink);
  }

  .card {
    padding: 20px;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-lg);
    background: var(--hs-surface);
  }

  /* The buddy on the left, the slot menu and the items on the right. */
  .wardrobe {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 18px;
  }

  .stagebox {
    flex: 1 1 260px;
    max-width: 320px;
    position: sticky;
    top: 20px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .preview {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 260px;
    border-radius: 16px;
  }

  .closet {
    flex: 999 1 520px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .slot-menu {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    width: fit-content;
    max-width: 100%;
    padding: 4px;
    border-radius: 14px;
    background: var(--hs-ground);
  }

  .slot-tab {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-height: 40px;
    padding: 0 13px;
    border: 0;
    border-radius: 11px;
    background: none;
    font: inherit;
    font-size: 14px;
    font-weight: 800;
    color: var(--hs-ink);
    cursor: pointer;
  }

  .slot-tab.empty {
    color: var(--hs-ink-subtle);
  }

  .slot-tab:hover {
    background: var(--hs-surface);
  }

  .slot-tab[aria-pressed="true"] {
    background: var(--hs-surface);
    color: var(--hs-accent-strong);
    box-shadow: 0 1px 2px rgb(27 34 54 / 0.12);
  }

  .slot-count {
    font-size: 12px;
    color: var(--hs-ink-subtle);
  }

  .slot-tab[aria-pressed="true"] .slot-count {
    color: var(--hs-accent-strong);
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .label {
    font-size: 13px;
    font-weight: 800;
    color: var(--hs-ink-muted);
  }

  .segments {
    display: inline-flex;
    gap: 2px;
    padding: 3px;
    border-radius: 11px;
    background: var(--hs-ground);
  }

  .segment {
    min-height: 34px;
    padding: 0 11px;
    border: 0;
    border-radius: 9px;
    background: none;
    font: inherit;
    font-size: 13.5px;
    font-weight: 800;
    color: var(--hs-ink-muted);
    cursor: pointer;
  }

  .segment[aria-pressed="true"] {
    background: var(--hs-surface);
    color: var(--hs-accent-strong);
    box-shadow: 0 1px 2px rgb(27 34 54 / 0.12);
  }

  .sort {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .sort :global(.select) {
    width: 170px;
  }

  .slot-tab:focus-visible,
  .segment:focus-visible,
  .item:focus-visible {
    outline: 3px solid var(--hs-accent);
    outline-offset: 2px;
  }

  .empty-slot {
    flex: 999 1 420px;
    gap: 10px;
  }

  .group {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 6px 12px;
    box-sizing: border-box;
    border: 2px solid var(--hs-line);
    border-radius: 12px;
    background: var(--hs-surface);
    font: inherit;
    font-size: 14px;
    font-weight: 700;
    color: var(--hs-ink);
    cursor: pointer;
  }

  .chip[aria-pressed="true"] {
    border-color: var(--hs-accent);
    background: var(--hs-pressed);
  }

  .rarity,
  .tag {
    padding: 3px 7px;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .tag {
    background: var(--hs-neutral-soft);
    color: var(--hs-neutral-strong);
  }

  .tag.only {
    background: var(--hs-gold-soft);
    color: var(--hs-ink);
    letter-spacing: 0;
    text-transform: none;
  }

  .note {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--hs-ink-muted);
  }

  .muted {
    font-weight: 600;
    color: var(--hs-ink-subtle);
  }

  /* The detail sits beside the grid, or above it when the window is narrow.
     With wrap-reverse the cross axis runs bottom to top, so flex-end means top. */
  .browse {
    display: flex;
    flex-wrap: wrap-reverse;
    align-items: flex-end;
    gap: 18px;
  }

  .grid {
    flex: 999 1 360px;
    min-width: 0;
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
    gap: 12px;
  }

  /* Every card fills its grid cell, so a row is as tall as its tallest card. */
  .grid > li {
    display: flex;
  }

  .item {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 10px 8px 12px;
    border: 1px solid var(--hs-line);
    border-bottom: 4px solid;
    border-radius: 16px;
    background: var(--hs-surface);
    font: inherit;
    color: var(--hs-ink);
    cursor: pointer;
  }

  /* Exotic: a slowly shifting ruby and gold frame. */
  .item.exotic {
    border: 2px solid transparent;
    background:
      linear-gradient(var(--hs-surface), var(--hs-surface)) padding-box,
      linear-gradient(120deg, #d7263d, #f5c542, #d7263d, #f5c542) border-box;
    background-size: 100% 100%, 300% 300%;
    animation: exotic-frame 6s ease-in-out infinite;
  }

  @keyframes exotic-frame {
    0%,
    100% {
      background-position: 0 0, 0% 50%;
    }
    50% {
      background-position: 0 0, 100% 50%;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .item.exotic {
      animation: none;
    }
  }

  .item {
    position: relative;
  }

  /*
   * Worn: an accent ring a little outside the card and a "Wearing" tag. Picked for the
   * detail: a dark ring the same way. The card itself keeps its rarity stripe and frame.
   */
  .item.worn {
    outline: 2px solid var(--hs-accent);
    outline-offset: 3px;
  }

  .item.picked:not(.worn) {
    outline: 2px solid var(--hs-ink);
    outline-offset: 3px;
  }

  .item.worn:focus-visible,
  .item.picked:focus-visible {
    outline-width: 3px;
  }

  .wearing {
    position: absolute;
    top: 6px;
    right: 6px;
    z-index: 1;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--hs-accent);
    color: var(--hs-on-accent);
    font-size: 10.5px;
    font-weight: 800;
  }

  .item.none {
    border-bottom-color: var(--hs-line);
  }

  .none-thumb {
    background: var(--hs-ground);
  }

  .thumb {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 104px;
    height: 104px;
    border-radius: 12px;
  }

  /* Room for two lines on every card; a longer name ends in an ellipsis. */
  .item-name {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    min-height: calc(2 * 1.25em);
    line-height: 1.25;
    font-size: 14px;
    font-weight: 800;
    text-align: center;
  }

  .item-rarity {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .detail {
    flex: 1 1 240px;
    position: sticky;
    top: 20px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .detail-art {
    display: flex;
    justify-content: center;
    padding: 8px 0;
    border-radius: 14px;
  }

  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .have {
    margin: 0;
    font-weight: 800;
    color: var(--hs-success-strong);
  }

  .primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 46px;
    padding: 0 18px;
    border: 0;
    border-radius: 12px;
    background: var(--hs-accent);
    color: var(--hs-on-accent);
    font: inherit;
    font-weight: 800;
    cursor: pointer;
  }

  .primary:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .as-link {
    text-decoration: none;
  }

  .secondary {
    align-self: flex-start;
    min-height: 44px;
    padding: 0 16px;
    border: 1px solid var(--hs-field-line);
    border-radius: 12px;
    background: var(--hs-surface);
    color: var(--hs-ink);
    font: inherit;
    font-weight: 800;
    cursor: pointer;
  }

  .sets {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 14px;
  }

  .set {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .set-art {
    position: relative;
    overflow: hidden;
    aspect-ratio: 16 / 9;
    border-radius: 12px;
  }

  .set-art svg {
    display: block;
    width: 100%;
    height: 100%;
  }

  .set-art .count {
    position: absolute;
    top: 8px;
    right: 8px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(20, 22, 40, 0.72);
    color: #f3f5fa;
    font-size: 12px;
    font-weight: 800;
  }

  .next {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: var(--hs-ink);
  }

  .done-tag {
    font-size: 12px;
    font-weight: 800;
    color: #c98f12;
  }

  .set-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
  }

  .count {
    font-size: 13px;
    font-weight: 800;
  }

  .bar {
    height: 8px;
    border-radius: 999px;
    background: var(--hs-neutral-soft);
    overflow: hidden;
  }

  .bar div {
    height: 100%;
  }

  .members {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--hs-ink-subtle);
  }

  .notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin: 0 0 18px;
    padding: 12px 16px;
    border-radius: var(--hs-radius-md);
    background: var(--hs-accent-soft);
    font-weight: 700;
  }

  .link {
    min-height: 28px;
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: var(--hs-accent-strong);
    text-decoration: underline;
    cursor: pointer;
  }

  button:focus-visible {
    outline: 3px solid var(--hs-accent);
    outline-offset: 2px;
  }
</style>
