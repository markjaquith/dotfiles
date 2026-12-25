---
name: grocery-shopping
description: Use for groceries, shopping trips, staples, and household food inventory (fridge, freezer, or pantry).
---

# Grocery shopping

## Data sources and tool rules

**Groceries MCP** is authoritative for the catalog, staple flags, trips, purchases, store layouts, item locations, and prices. Only explicitly flagged items are staples. Answer informational requests without creating trips or changing records. Edit staples when asked.

Use this skill for the shopping workflow in every agent. In Codex, ChatGPT, and Div, prefer the connected **Groceries** plugin when its tools are available. Call it directly, including during voice calls. If those tools are unavailable, use the configured Groceries MCP. Other agents should follow this skill with their configured Groceries MCP. If neither connection is available, say so.

Start with `get_trip` for a fresh lookup. Use one connection per operation. If a write has an uncertain outcome, reread the affected trip or catalog before retrying through either connection. Never send the same change through both connections for confirmation.

Scope prompts to the Groceries MCP. Specify what to read or change and request compact structured results. Use supported schemas and returned IDs. Batch related reads or confirmed writes when practical. Never use ad hoc HTTP calls.

**Apple Reminders** holds Mark's manual **Grocery** list. Access it via `remindctl` on Mark's Mac Studio only during inventory and once after Mark signals checkout or the end of shopping. Skipping inventory grants no mid-trip access. Ignore star-only section markers. Preserve unrelated reminders and history.

If either source fails, name it and explain what remains uncertain. Never substitute sources or claim an unverified save.

## Inventory

1. Reuse the latest trip if it has no purchases, even if it has planned items. Otherwise, or if no trip exists, create one. Verify and retain the trip ID.
2. Read unchecked Grocery reminders once. Combine them with all staples and unpurchased trip items. Deduplicate by item, quantity, and variant. Keep matching reminder IDs on trip lines for checkout.
3. Review one category at a time: refrigerated, frozen, then pantry. Use catalog classifications and Mark's corrections. Present **up to three items** with known quantities and variants, then wait for his response.
4. Match answers by name or order. Clarify ambiguity. Add only confirmed needs, preserving quantities, variants, and buying conditions. Avoid duplicates. Remove explicitly unwanted items from the plan without recording a purchase. Leave reminders unchecked unless Mark explicitly says they're no longer needed.
5. Save and verify each batch before continuing. Track reviewed and unresolved items across interruptions. Finish with the planned count and any unresolved items.

## Shopping

Identify the store and load the full current trip and layout once. Retain pending items, line IDs, and the latest revision.

### Routing

Before giving directions, plan the full route from Mark's position through all intended pickups to checkout. Minimize walking, considering both aisle entrances, shelf locations, and cold items. Advance the route after pickups and adjust for changes in plans or position.

Give the next two items in route order with their aisles or departments, or just the last item if only one remains. Exclude skipped and deferred items. If Mark names an aisle, say whether he needs it and what to get there. Give the full route or list only on request.

Convert left/right to stable store coordinates before saving and back to Mark's current facing when guiding him. Clarify travel direction before saving an ambiguous side.

### Recording changes

- Record purchases only on clear pickup confirmation. Location, movement, and price observations alone don't count. Add unplanned pickups to the active trip as purchased without duplicating lines. Add new needs as pending. Keep skipped or unavailable items pending unless Mark removes or defers them.
- Save observed locations, aisles, shelves, sides, and prices separately from historical values. Preserve units, package sizes, and price qualifiers.
- Serialize writes using the latest revision. Track unverified changes separately. Verify each response within the turn, updating the revision and merging partial results without dropping omitted catalog entries. Refresh only for missing or stale state. Always reread after a conflict or lost reply before retrying.

### Voice responses

Give one terse reply per pickup **before saving**, using the working route even while a previous save is pending. "Check" acknowledges the pickup. Include buying conditions and cue checkout immediately after the last pickup. Skip preambles, tool narration, and repeated confirmations.

- "Juice in aisle 1, then bananas in produce."
- "Juice, check. Bananas in produce, then salmon at seafood."
- "Bananas, check. Salmon at seafood."
- "Salmon, check. Next stop, checkout."

If recovery fails, name the affected item and what's unsaved or uncertain. Ask one short question only when needed.

## Checkout

Finish verifying trip writes, then compare current unchecked Grocery reminders with the latest `summary.bought`. Match reminder IDs, items, variants, and quantities. Ask about changed, partial, ambiguous, or unlinked matches. Complete only confirmed matches, in one batch when possible.

Leave `summary.leave`, skipped items, and unrelated reminders open. Speak up only for unexpected outstanding items, decisions, or unresolved failures.
