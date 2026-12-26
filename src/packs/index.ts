import type { Pack } from "@/core/types";
import { fssaiPack } from "./fssai";

// The registry. To support a new kind of notice, write a pack and add it to this list.
// Nothing in core/, providers/ or app/ needs to change.
export const PACKS: Pack[] = [fssaiPack];

export const getPack = (id: string): Pack | undefined => PACKS.find((p) => p.id === id);

export const allCases = () => PACKS.flatMap((p) => p.cases);
