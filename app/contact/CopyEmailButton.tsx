'use client'

import { useState } from 'react'
import { Check, Copy, Mail } from 'lucide-react'
import { toast } from 'sonner'

export default function CopyEmailButton({ email }: { email: string }) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(email)
      setCopied(true)
      toast.success(`Copied ${email}`)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Could not copy email address')
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <a
        href={`mailto:${email}`}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-black text-white text-sm font-karla font-medium hover:bg-zinc-800 transition-colors"
      >
        <Mail className="w-4 h-4" strokeWidth={1.75} />
        <span>Email us</span>
      </a>
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white border border-zinc-200 hover:border-sage text-sm font-karla text-zinc-700 hover:text-black transition-colors cursor-pointer"
      >
        {copied ? (
          <>
            <Check className="w-4 h-4 text-sage" strokeWidth={2} />
            <span>Copied</span>
          </>
        ) : (
          <>
            <Copy className="w-4 h-4 text-zinc-500" strokeWidth={1.75} />
            <span>Copy address</span>
          </>
        )}
      </button>
    </div>
  )
}
