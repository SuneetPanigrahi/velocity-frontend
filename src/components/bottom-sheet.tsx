"use client"

import {
  Sheet as BottomSheet,
  SheetClose as BottomSheetClose,
  SheetContent as BottomSheetContentBase,
  SheetDescription as BottomSheetDescription,
  SheetFooter as BottomSheetFooter,
  SheetHeader as BottomSheetHeader,
  SheetTitle as BottomSheetTitle,
  SheetTrigger as BottomSheetTrigger,
} from "@/components/ui/sheet"
import { cn } from "@/lib/utils"

function BottomSheetContent({
  className,
  ...props
}: Omit<React.ComponentProps<typeof BottomSheetContentBase>, "side">) {
  return (
    <BottomSheetContentBase
      side="bottom"
      className={cn("max-h-[85vh] rounded-t-xl", className)}
      {...props}
    />
  )
}

export {
  BottomSheet,
  BottomSheetClose,
  BottomSheetContent,
  BottomSheetDescription,
  BottomSheetFooter,
  BottomSheetHeader,
  BottomSheetTitle,
  BottomSheetTrigger,
}
