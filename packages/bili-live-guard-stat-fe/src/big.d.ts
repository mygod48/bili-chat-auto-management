declare module 'big.js' {
  type BigSource = number | string | Big

  export default class Big {
    constructor(n: BigSource)
    static roundDown: 0
    static roundHalfUp: 1
    static roundHalfEven: 2
    static roundUp: 3
    plus(n: BigSource): Big
    minus(n: BigSource): Big
    times(n: BigSource): Big
    div(n: BigSource): Big
    abs(): Big
    gt(n: BigSource): boolean
    lt(n: BigSource): boolean
    eq(n: BigSource): boolean
    round(dp?: number, rm?: number): Big
    toFixed(dp?: number, rm?: number): string
    toNumber(): number
  }
}
