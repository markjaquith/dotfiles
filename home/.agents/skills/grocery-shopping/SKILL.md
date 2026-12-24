---
name: grocery-shopping
description: Help Mark with groceries, grocery shopping, grocery staples, and household food inventory (fridge, freezer, or pantry). Use his Groceries MCP for staples, trips, purchases, and store layouts. His Grocery list in Apple Reminders (via remindctl) is manually populated and should be kept in sync while shopping.
---

# Grocery shopping

## Access the data without rediscovering the setup

- The **Groceries MCP** is the source of truth for the item catalog, staple flags, grocery trips, purchases, and store-specific layout/location and price information. Use its actual tool schemas and returned IDs; don't invent operations or assume that an item is a staple simply because it has been bought often.
- The **Grocery** list in Apple Reminders is a manually populated list of additional needs, not the staple catalog or a substitute for the MCP. Use `remindctl` on Mark's Mac Studio to read unchecked entries and check them off when relevant purchases are confirmed. Ignore star-only entries entirely; they're section markers. Preserve unrelated reminders and don't delete history.
- Prefer directly exposed Groceries MCP tools if available. Otherwise attach Mark's Mac Studio and use its configured Codex MCP client. The configuration is in `~/.codex/config.toml` under `mcp_servers.groceries`; authentication is already configured via a headers helper. Never print the helper's output or credentials.

Working fallback (the old `codex` on PATH cannot handle this remote MCP configuration):

```sh
RUST_LOG=warn /Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex exec \
  --skip-git-repo-check --ephemeral -C /tmp --color never \
  -c 'mcp_servers.node_repl.enabled=false' \
  -c 'mcp_servers.computer-use.enabled=false' \
  -c 'mcp_servers.solidcraft.enabled=false' \
  '<specific grocery MCP operation, trip ID, and required result>'
```

Scope the prompt to the groceries MCP; tell it exactly what to read or change and return compact structured results. Use read-only operations for informational requests. Batch related reads or confirmed writes into one invocation when practical, especially during voice shopping. Do not use ad hoc HTTP calls: direct Python HTTP failed at Cloudflare, while the configured client worked. If either source fails, be clear which one; do not silently substitute or claim a write succeeded. Read `remindctl --help` if needed to verify the local syntax.

## Inventory before shopping

When Mark asks to do food/grocery inventory:

1. Look up the latest grocery trip in the MCP. If none exists, create one. Reuse the latest trip if nothing has been marked purchased on it (even if it already has planned items). If the latest trip has purchases, start a new trip rather than altering the old trip. Keep its ID for subsequent operations; verify creation/reuse before continuing.
2. Pull all explicitly flagged staples from the MCP, plus currently unchecked Grocery reminders. Deduplicate by matching actual items, quantities, and variants; retain the relationship to matching reminder entries. Include existing unpurchased trip items as well, so nothing is missed. Don't assume everything on the manual list is a staple or automatically needed.
3. Group the combined candidate inventory in this order: refrigerated, frozen, pantry/shelf-stable. Use catalog classifications and Mark's corrections; ask only for important unknowns. Within each group, present at most **three items at a time**, with quantities/variants when available. Wait for his response before the next batch. Don't read him the whole list or jump to another category prematurely.
4. Interpret "good," "fine," "we have enough," or equivalent as no need to add that item. Interpret "need," "out of," "should get," or equivalent as a request to add it to the current trip, preserving any specified quantity, variant, or condition (e.g., only if cheap). Match answers to the items in order or by name; if one response is ambiguous, clarify rather than guessing. If a needed item is already planned, avoid duplicating it. If he explicitly says an existing planned item is no longer needed, update its planned state appropriately, without recording a purchase. Leave a manual reminder unchecked unless he explicitly wants to clear it or confirms a purchase.
5. Save each batch's confirmed needs to the trip using the MCP, verify the returned state, and move on. Keep track of reviewed and unresolved items across interruptions. After all three categories, briefly summarize how many items are planned and any unresolved items; do not overwhelm Mark with another full list unless requested.

## Live shopping

When Mark says he's shopping, load the current trip's entire planned-but-unpurchased set and the relevant store layout from the MCP. Identify the actual store/location if it isn't established; layouts vary by branch. Read the unchecked manual reminders and reconcile any matching needs or additions Mark confirms; don't create duplicate trip entries.

- Plan an efficient route from his current location, considering entrance, aisle connections, direction of travel, aisle-side locations, and his progress. Avoid backtracking where possible, but adapt as he moves or conditions change. Prefer refrigerated/frozen items late where this is practical without excessive backtracking.
- In conversation, give just the immediate next item, aisle, or small group at the next stop. If he names an aisle, say whether he needs it and what to get there. Don't dump the remaining list or recite the entire route unless he asks.
- Treat location, movement, and purchases as distinct. If Mark tells you where he is or what he is looking at, don't mark something purchased until he says he's gotten it or otherwise clearly confirms. A skipped item because of price or stock stays pending unless he explicitly removes or defers it.
- When he gets an item, mark it purchased on the active MCP trip and check off any corresponding unchecked Grocery reminder using `remindctl`. Verify both updates, and reconcile a partial failure before claiming both succeeded. When he spontaneously gets something not planned, add it to the same trip and immediately mark it purchased (don't add duplicates). If he says he needs something but hasn't picked it up, add it as pending instead.
- He may tell you a new store location, aisle, shelf, side, or price. Save the actual observation to the relevant item/store/trip using supported MCP fields, preserving units, package size, and price qualifiers. Don't confuse a sale sign or quoted price with a confirmed purchase. Distinguish current observations from historical values. Never guess coordinates, prices, store, or direction.
- Left/right is relative to his direction of travel, not fixed. Establish which end he entered from and whether he's facing north/south/east/west or moving from one named end toward another, and map left/right to a stable store-side or cardinal direction using the known layout. If the direction is unclear, ask a short clarifying question before persisting a side. Use cardinal directions directly when he gives them, and transform instructions back into his current facing when guiding him. Don't reverse an aisle's side when he turns around.
- Recalculate next stops after additions, completions, or changes in position. Maintain a pending set including any intentionally skipped or unavailable item; don't let them silently disappear. Before he leaves/heads to checkout, reconcile the MCP trip and relevant Grocery reminders against confirmed purchases. Tell him when he has gotten everything, and call out anything outstanding or explicitly deferred rather than saying everything is done when it isn't.

## Conversation style

Mark values speed and low cognitive load, especially in voice. Use brief, natural replies, with at most three inventory candidates at a time. In the store, say what to get next and handle routine tracking promptly without narrating tools. If a request is just for staples or inventory information rather than an inventory walkthrough, answer it from the appropriate MCP data without creating a trip or changing any records.
