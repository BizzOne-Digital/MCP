/** Shared menu types and helpers (used by the flat adapter and the layout drivers). */

export type Doc = Record<string, unknown>;

export type OptionGroup = {
  key: string;
  label: string;
  minSelect: number;
  maxSelect: number;
  isRequired: boolean;
  options: { key: string; label: string; priceModifier: number; badge: string }[];
};

export type MenuCategory = {
  id: string;
  name: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
  itemCount: number;
};

export type MenuItem = {
  id: string;
  name: string;
  description: string;
  price: number;
  categoryId: string;
  image: string;
  isAvailable: boolean;
  sortOrder: number;
  optionGroups: OptionGroup[] | null;
};

export type CategoryInput = {
  name?: string;
  description?: string;
  sortOrder?: number;
  isActive?: boolean;
};

export type ItemInput = {
  name?: string;
  description?: string;
  price?: number;
  categoryId?: string;
  image?: string;
  isAvailable?: boolean;
  sortOrder?: number;
  optionGroups?: OptionGroup[];
};

export type CopyResult = {
  categoryCreated: boolean;
  itemsCreated: number;
  itemsSkipped: number;
};

export type MenuFeatures = {
  description: boolean;
  image: boolean;
  availability: boolean;
  categoryActive: boolean;
  categoryDescription: boolean;
  categorySort: boolean;
  optionGroups: boolean;
  /** Categories exist only as text on items (no category records): a new one is saved with its first item. */
  categoryFromItems: boolean;
};

export class MenuError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

export function validatePrice(price: number) {
  if (!Number.isFinite(price) || price < 0 || price > 100000) {
    throw new MenuError("Enter a valid price.");
  }
  return Math.round(price * 100) / 100;
}
