'use client'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

interface MissingContactDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
  /** In modifica il cliente esiste gia': cambia solo come lo si racconta. */
  isEditing?: boolean
}

/** Conferma richiesta quando si salva un cliente senza nominativo o senza telefono. */
export function MissingContactDialog({
  open,
  onOpenChange,
  onConfirm,
  isEditing = false,
}: MissingContactDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Nominativo o telefono mancanti. Vuoi procedere?</AlertDialogTitle>
          <AlertDialogDescription>
            {isEditing
              ? 'Il cliente verrà salvato senza i dati di contatto completi.'
              : 'Il cliente verrà creato senza i dati di contatto completi.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annulla</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Continua</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
