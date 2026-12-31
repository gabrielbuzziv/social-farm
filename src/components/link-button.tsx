import type { VariantProps } from 'class-variance-authority'
import type { ComponentProps, ReactNode } from 'react'
import { Link } from 'react-router'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface LinkButtonProps extends ComponentProps<typeof Link>, VariantProps<typeof buttonVariants> {}

/** Link com cara de botão. Um `Button` com `render` seria anunciado como botão pelo leitor de tela. */
export const LinkButton = ({ variant, size, className, ...props }: LinkButtonProps): ReactNode => (
  <Link data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />
)
