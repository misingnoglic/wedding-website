'use client'

import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'

export interface FaqItem {
  question: string
  answer: ReactNode
}

export default function FaqAccordion({ faqs }: { faqs: FaqItem[] }) {
  const [openIndices, setOpenIndices] = useState<Set<number>>(() => new Set([0]))

  const allOpen = openIndices.size === faqs.length

  function toggle(index: number) {
    setOpenIndices((prev) => {
      const next = new Set(prev)
      if (next.has(index)) {
        next.delete(index)
      } else {
        next.add(index)
      }
      return next
    })
  }

  function toggleAll() {
    if (allOpen) {
      setOpenIndices(new Set())
    } else {
      setOpenIndices(new Set(faqs.map((_, i) => i)))
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-4">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={toggleAll}
            className="text-xs font-karla uppercase tracking-widest text-zinc-400 hover:text-black transition-colors cursor-pointer"
          >
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        </div>

        <div className="divide-y divide-zinc-200 border-t border-b border-zinc-200">
          {faqs.map((faq, index) => {
            const isOpen = openIndices.has(index)
            return (
              <div key={faq.question} className="py-5">
                <button
                  type="button"
                  onClick={() => toggle(index)}
                  aria-expanded={isOpen}
                  className="w-full flex items-center justify-between gap-4 text-left group cursor-pointer"
                >
                  <span className="text-lg md:text-xl font-sans font-medium text-black group-hover:text-sage transition-colors">
                    {faq.question}
                  </span>
                  <motion.span
                    animate={{ rotate: isOpen ? 180 : 0 }}
                    transition={{ duration: 0.2, ease: 'easeOut' }}
                    className="shrink-0 text-zinc-400 group-hover:text-sage transition-colors"
                  >
                    <ChevronDown className="w-5 h-5" strokeWidth={1.75} />
                  </motion.span>
                </button>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: 'easeOut' }}
                      className="overflow-hidden"
                    >
                      <p className="pt-3 pr-8 text-zinc-600 font-karla leading-relaxed">
                        {faq.answer}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )
          })}
        </div>
      </div>
    </MotionConfig>
  )
}
