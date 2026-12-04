import { getShareData, showShareSheet } from '@devvit/web/client'
import { formatSimpleShareText, type SimpleShareInput } from '../../shared/share-formatter'

// Reddit's native share sheet (or a copy to the clipboard on desktop). Unlike the
// score comment, it reaches people outside the subreddit. The link carries a
// marker, so the app can count opens that came from a shared result.

const RESULT_SHARE_DATA = 'result'

export const formatResultShareText = (input: SimpleShareInput): string =>
  `${formatSimpleShareText(input)}\nCan you beat my time?`

/** Opens the share sheet for a solve. Resolves false if Reddit couldn't open it. */
export const shareResult = async (input: SimpleShareInput): Promise<boolean> => {
  try {
    await showShareSheet({
      title: `Binary Grid #${input.dayNumber}`,
      text: formatResultShareText(input),
      data: RESULT_SHARE_DATA,
    })
    return true
  } catch {
    return false
  }
}

/** True when this launch came from a result someone shared. False outside Reddit. */
export const openedFromSharedResult = (): boolean => {
  try {
    return getShareData() === RESULT_SHARE_DATA
  } catch {
    return false
  }
}
