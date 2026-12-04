import { useEffect, useRef } from 'react'
import { useData } from '../data/useData.js'
import { amount } from '../format.js'
import { DAY_NAMES } from '../plan/generatePlan.js'

// Bottom sheet with a meal's ingredients (scaled to how many it is cooked for) and steps.
export default function MealSheet({ meal, dayIndex, onClose }) {
  const { status, data } = useData()
  const closeRef = useRef(null)

  useEffect(() => {
    const opener = document.activeElement
    closeRef.current?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener?.focus?.()
    }
  }, [onClose])

  const recipe = data?.recipes.find((r) => r.id === meal.recipeId)
  const ingredients = data?.ingredients.filter((i) => i.recipeId === meal.recipeId) ?? []
  const leftover = meal.kind === 'leftover'
  const who = meal.servings === 1 ? '1 person' : `${meal.servings} people`

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="fade absolute inset-0 bg-green/40" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        className="sheet relative flex max-h-[85dvh] w-full max-w-[390px] flex-col rounded-t-[28px] bg-white"
      >
        <div className="flex items-start gap-3 px-6 pb-3 pt-5">
          <div className="min-w-0 flex-1">
            <h2 id="sheet-title" className="text-[24px] font-extrabold leading-[1.1] tracking-heading">{meal.name}</h2>
            <p className="mt-1.5 text-[15px] text-green-soft">
              {leftover
                ? `Leftover from ${DAY_NAMES[meal.leftoverFrom]}'s dinner`
                : meal.noCooking
                  ? `No cooking, for ${who}`
                  : `${meal.minutes} min, for ${who}`}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-fill"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0F4D3A" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="overflow-y-auto px-6 pb-8">
          {leftover ? (
            <p className="rounded-2xl bg-yellow-pale p-4 text-[16px] leading-[1.45] text-yellow-ink">
              You cooked extra of this last night. Heat it until it is steaming hot all the way through. Nothing to buy for this meal.
            </p>
          ) : status !== 'ready' ? (
            <p className="text-[16px] text-green-soft">{status === 'error' ? 'Recipe details need an internet connection.' : 'Loading the recipe…'}</p>
          ) : (
            <>
              {meal.cookExtra && (
                <p className="mb-4 rounded-2xl bg-yellow-pale p-4 text-[15px] font-semibold leading-[1.4] text-yellow-ink">
                  Cook double tonight. Half is tomorrow&rsquo;s lunch.
                </p>
              )}
              <h3 className="text-[19px] font-extrabold">What you need</h3>
              <ul className="mt-1">
                {ingredients.map((i) => (
                  <li key={i.ingredient} className="flex justify-between gap-4 border-b border-line py-2.5 text-[17px]">
                    <span>{i.ingredient}</span>
                    <span className="font-bold tabular-nums">{amount(i.qtyPerServing * meal.servings, i.unit)}</span>
                  </li>
                ))}
              </ul>
              <h3 className="mt-5 text-[19px] font-extrabold">How to cook it</h3>
              <p className="mt-2 text-[17px] leading-[1.5]">{recipe?.steps}</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
