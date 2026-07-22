"use client"

import * as React from "react"

import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"

type MultiStepFormStep = {
  id: string
  title: string
  content: React.ReactNode
  /** Return false (or reject) to block moving past this step. */
  validate?: () => boolean | Promise<boolean>
}

function MultiStepForm({
  steps,
  onSubmit,
  submitLabel = "Submit",
  onStepChange,
  className,
}: {
  steps: MultiStepFormStep[]
  onSubmit: () => void | Promise<void>
  submitLabel?: string
  onStepChange?: (index: number) => void
  className?: string
}) {
  const [stepIndex, setStepIndex] = React.useState(0)
  const [isAdvancing, setIsAdvancing] = React.useState(false)

  const step = steps[stepIndex]
  const isFirst = stepIndex === 0
  const isLast = stepIndex === steps.length - 1
  const progress = ((stepIndex + 1) / steps.length) * 100

  const goToStep = (index: number) => {
    setStepIndex(index)
    onStepChange?.(index)
  }

  const handleBack = () => {
    if (!isFirst) goToStep(stepIndex - 1)
  }

  const handleNext = async () => {
    setIsAdvancing(true)
    try {
      const canProceed = (await step.validate?.()) ?? true
      if (!canProceed) return

      if (isLast) {
        await onSubmit()
      } else {
        goToStep(stepIndex + 1)
      }
    } finally {
      setIsAdvancing(false)
    }
  }

  return (
    <div className={cn("flex w-full max-w-md flex-col gap-6", className)}>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Step {stepIndex + 1} of {steps.length}
          </span>
          <span>{step.title}</span>
        </div>
        <Progress value={progress} />
      </div>

      <div className="flex flex-col gap-4">{step.content}</div>

      <div className="flex justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={handleBack}
          disabled={isFirst || isAdvancing}
        >
          Back
        </Button>
        <Button type="button" onClick={handleNext} disabled={isAdvancing}>
          {isLast ? submitLabel : "Next"}
        </Button>
      </div>
    </div>
  )
}

export { MultiStepForm, type MultiStepFormStep }
