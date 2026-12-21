export type Diet = 'nonveg' | 'eggetarian' | 'veg' | 'jain';
export type Status = 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
export type Point = { lat: number; lng: number };
export type Profile = Point & { userId: string; diet: Diet; allergens: string[]; budget?: number };
export type Restaurant = Point & { id: string; openHours: string; isOpen: boolean };
export type Dish = { id: string; restaurantId: string; name: string; price: number; vegType?: 'veg' | 'egg' | 'nonveg';
  jainFriendly?: boolean; allergens?: string[]; prepMin: number };
export type Cart = { id: string; userId: string; restaurantId?: string; version: number;
  items: Map<string, number>; extraAllergens: string[]; diet?: Diet; budget?: number };

export class DomainError extends Error {
  code: string; nextStep: string;
  constructor(code: string, message: string, nextStep: string) {
    super(message); this.code = code; this.nextStep = nextStep;
  }
}
