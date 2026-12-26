"use client"

import {
  Apple, Beer, Citrus, Coffee, CupSoda, Droplets, Dumbbell,
  Egg, GlassWater, Leaf, Martini, Milk, Package,
  Pill, Salad, Snowflake, Sparkles, Tag, Utensils, UtensilsCrossed,
  Wine, Zap, type LucideIcon,
} from "lucide-react"
import { CraftedGlyph } from "@/components/crafted/CraftedGlyph"

export const DRINK_ICONS: Record<string, LucideIcon> = {
  water: Droplets,
  sparkling: GlassWater,
  coffee: Coffee,
  tea: Leaf,
  matcha: Leaf,
  mate: CupSoda,
  juice: Citrus,
  soda: CupSoda,
  milk: Milk,
  beer: Beer,
  wine: Wine,
  spirits: Martini,
  alcohol: Wine,
  other: CupSoda,
}

export const COMPOUND_ICONS: Record<string, LucideIcon> = {
  espresso: Coffee,
  filter_coffee: Coffee,
  coffee: Coffee,
  americano: Coffee,
  latte: Coffee,
  flat_white: Coffee,
  cappuccino: Coffee,
  cold_brew: Snowflake,
  green_tea: Leaf,
  black_tea: Leaf,
  matcha: Leaf,
  tea: Leaf,
  mate: CupSoda,
  energy_drink: Zap,
  pre_workout: Dumbbell,
  cola: CupSoda,
  cocoa: Coffee,
}

export const MEAL_ICONS: Record<string, LucideIcon> = {
  breakfast: Egg,
  lunch: Salad,
  dinner: Utensils,
  snack: Apple,
  other: Package,
}

export const MED_CATEGORY_ICONS: Record<string, LucideIcon> = {
  "": Sparkles,
  Medications: Pill,
  Vitamins: Leaf,
  Drinks: CupSoda,
  General: Tag,
}

export const SUBSTANCE_ICONS: Record<string, LucideIcon> = {
  caffeine: Coffee,
  alcohol: Wine,
  med: Pill,
}

export function drinkIcon(type: string, note?: string): LucideIcon {
  const n = (note ?? "").toLowerCase()
  if (n.includes("cold brew")) return Snowflake
  if (n.includes("energy")) return Zap
  if (n.includes("batch")) return Coffee
  if (n.includes("syrup")) return CupSoda
  return DRINK_ICONS[type] ?? CupSoda
}

export function DrinkGlyph({
  type, note, emoji, className = "h-4 w-4", emojiClassName = "text-sm",
}: {
  type: string
  note?: string
  emoji: string
  className?: string
  emojiClassName?: string
}) {
  return <CraftedGlyph icon={drinkIcon(type, note)} emoji={emoji} className={className} emojiClassName={emojiClassName} />
}

export function CompoundGlyph({
  compound, emoji, className = "h-4 w-4", emojiClassName = "text-lg",
}: {
  compound: string
  emoji: string
  className?: string
  emojiClassName?: string
}) {
  return (
    <CraftedGlyph
      icon={COMPOUND_ICONS[compound] ?? Coffee}
      emoji={emoji}
      className={className}
      emojiClassName={emojiClassName}
    />
  )
}

export function MealGlyph({
  mealType, emoji, className = "h-4 w-4", emojiClassName = "text-lg",
}: {
  mealType: string
  emoji: string
  className?: string
  emojiClassName?: string
}) {
  return (
    <CraftedGlyph
      icon={MEAL_ICONS[mealType] ?? UtensilsCrossed}
      emoji={emoji}
      className={className}
      emojiClassName={emojiClassName}
    />
  )
}

export function MedCategoryGlyph({
  category, emoji, className = "h-4 w-4", emojiClassName = "text-base leading-none",
}: {
  category: string
  emoji: string
  className?: string
  emojiClassName?: string
}) {
  return (
    <CraftedGlyph
      icon={MED_CATEGORY_ICONS[category] ?? Tag}
      emoji={emoji}
      className={className}
      emojiClassName={emojiClassName}
    />
  )
}

export function SubstanceGlyph({
  kind, emoji, className = "h-3.5 w-3.5", emojiClassName = "",
}: {
  kind: string
  emoji: string
  className?: string
  emojiClassName?: string
}) {
  return (
    <CraftedGlyph
      icon={SUBSTANCE_ICONS[kind] ?? Pill}
      emoji={emoji}
      className={className}
      emojiClassName={emojiClassName}
    />
  )
}

