const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export const money = (cents: number) => usd.format(cents / 100)
export const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : '—')
