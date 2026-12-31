import { describe, expect, it } from 'vitest'
import { cubePaletteCss, gradientVector, roleDirection } from './palette'

const HUES = { workspace: 104, forge: 28, features: 217 }

describe('cubePaletteCss', () => {
  it('cuts the light gaps from the white page', () => {
    expect(cubePaletteCss('.hero', HUES)).toContain('.hero{--cube-gap:#ffffff;')
  })

  it('cuts the dark gaps from the dark page', () => {
    expect(cubePaletteCss('.hero', HUES)).toContain('.dark .hero{--cube-gap:#0f172a;')
  })

  it('gives a two-stop face its midpoint as a third stop', () => {
    expect(cubePaletteCss('.hero', HUES)).toContain('--cube-top-0:#4A5568;--cube-top-1:#323a4a;--cube-top-2:#1A202C')
  })

  it('keeps a three-stop face as declared', () => {
    expect(cubePaletteCss('.hero', HUES)).toContain('--cube-left-0:#0052D4;--cube-left-1:#4364F7;--cube-left-2:#6FB1FC')
  })

  it('tints each product from its own hue', () => {
    expect(cubePaletteCss('.hero', HUES)).toContain('--cube-forge-ink:hsl(28 62% 44%)')
  })
})

describe('gradientVector', () => {
  it('runs a top face down', () => {
    expect(gradientVector(roleDirection('top'))).toEqual([0.5, 0, 0.5, 1])
  })

  it('runs a left face up to the right', () => {
    expect(gradientVector(roleDirection('left'))).toEqual([0, 1, 1, 0])
  })

  it('runs a right face down to the right', () => {
    expect(gradientVector(roleDirection('right'))).toEqual([0, 0, 1, 1])
  })
})
