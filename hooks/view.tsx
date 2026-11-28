// The pane's lines as elements: a row of text segments, or a row of segments and pictures.

import type { BoxProps, ElementConstructor, ImageProps, RenderElement, TextProps } from 'claude-code'

import { isPic, type Line } from './scene'

export type Els = {
  Box: ElementConstructor<BoxProps>
  Text: ElementConstructor<TextProps>
  Image?: ElementConstructor<ImageProps>
}

/** The tree for the pane: one element per terminal row. */
export function paneTree(els: Els, lines: readonly Line[]): RenderElement {
  const { Box, Text, Image } = els
  const row = (line: Line) => {
    if (line.length === 0) return <Text> </Text>
    if (!Image || !line.some(isPic)) {
      return (
        <Text>
          {line.map(x => (isPic(x)
            ? <Text dimColor>{x.alt}</Text>
            : <Text color={x.fg} backgroundColor={x.bg} bold={x.bold} dimColor={x.dim}>{x.t}</Text>))}
        </Text>
      )
    }
    return (
      <Box flexDirection="row">
        {line.map(x => (isPic(x)
          ? <Image source={{ rgba: x.b64, width: x.img.w, height: x.img.h }} columns={x.cols} rows={1} alt={x.alt} />
          : <Text color={x.fg} backgroundColor={x.bg} bold={x.bold} dimColor={x.dim}>{x.t}</Text>))}
      </Box>
    )
  }
  return <Box flexDirection="column">{lines.map(row)}</Box>
}
