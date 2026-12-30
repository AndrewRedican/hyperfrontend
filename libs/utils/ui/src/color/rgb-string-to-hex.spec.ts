import { describe, expect, it } from '@hyperfrontend/testing'
import { rgbStringToHex } from './rgb-string-to-hex'

describe('rgbStringToHex', () => {
  it('converts an RGB string to its HEX equivalent', () => {
    expect(rgbStringToHex('rgb(10,81,90)')).toBe('#0a515a')
  })

  it('converts an RGBA string to its HEX equivalent', () => {
    expect(rgbStringToHex('rgba(10,81,90,0.42745098039215684)')).toBe('#0a515a6d')
  })

  it('converts an RGBA string with alpha 1 to its HEX equivalent', () => {
    expect(rgbStringToHex('rgba(10,81,90,1)')).toBe('#0a515aff')
  })

  it('converts an RGBA string with alpha 0 to its HEX equivalent', () => {
    expect(rgbStringToHex('rgba(10,81,90,0)')).toBe('#0a515a00')
  })

  it.each([
    ['rgb(256, 81, 90)', 'a channel above 255'],
    ['rgba(10, 81, 90, 1.2)', 'an alpha above 1'],
    ['rgba(10, 81, 90, -0.1)', 'a negative alpha'],
    ['not a color', 'no color notation'],
    ['hsl(10, 81, 90)', 'another color notation'],
    ['rgb(10, 81, 90', 'no closing parenthesis'],
    ['rgb(10, 81)', 'too few channels'],
    ['rgb(10, 81, 90, 1, 1)', 'too many channels'],
    ['rgb(10, x, 90)', 'a channel that is not a number'],
    ['rgba(10, 81, 90, x)', 'an alpha that is not a number'],
    ['rgba(10, 81, 90, )', 'an empty alpha'],
    ['rgba(10, 81, 90, 0.5.1)', 'an alpha with two decimal points'],
    ['rgba(10, 81, 90, .)', 'an alpha that is only a decimal point'],
  ])('throws an error for the invalid RGB or RGBA string %p, with %s', (rgbString: string) => {
    expect(() => rgbStringToHex(rgbString)).toThrow('Invalid RGB or RGBA string')
  })

  it.each([
    ['rgb( 10 , 81 , 90 )', '#0a515a'],
    ['RGBA(10, 81, 90, .5)', '#0a515a80'],
    ['  rgb(10, 81, 90)  ', '#0a515a'],
  ])('accepts the spacing and number forms CSS allows in %p', (rgbString: string, hex: string) => {
    expect(rgbStringToHex(rgbString)).toBe(hex)
  })
})
