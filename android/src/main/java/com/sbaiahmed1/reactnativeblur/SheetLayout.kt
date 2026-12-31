package com.sbaiahmed1.reactnativeblur

/** Stacks the backdrops of several hosts down one sheet of scaled px, each cell with padding around it. */
internal class SheetLayout(private val scale: Int, private val padding: Int) {
  var count = 0
    private set
  var width = 0
    private set
  var height = 0
    private set

  /** Left, top, right and bottom of each host's cell, without its padding. */
  val cells = FloatArray(MAX_HOSTS * 4)

  fun clear() {
    count = 0
    width = 0
    height = 0
    cells.fill(0f)
  }

  /** Adds a host of [hostWidth] by [hostHeight] view px and returns its index, or -1 when the sheet is full. The first one always fits. */
  fun add(hostWidth: Int, hostHeight: Int): Int {
    val cellWidth = BackdropReduction.nodeSize(hostWidth, scale)
    val cellHeight = BackdropReduction.nodeSize(hostHeight, scale)
    val nextHeight = height + cellHeight + padding * 2
    if (count == MAX_HOSTS || (count > 0 && nextHeight > MAX_SIZE)) return -1
    val offset = count * 4
    cells[offset] = padding.toFloat()
    cells[offset + 1] = (height + padding).toFloat()
    cells[offset + 2] = (padding + cellWidth).toFloat()
    cells[offset + 3] = (height + padding + cellHeight).toFloat()
    width = maxOf(width, cellWidth + padding * 2)
    height = nextHeight
    return count++
  }

  companion object {
    /** The array length in the sheet shader. */
    const val MAX_HOSTS = 16

    /** The largest texture every OpenGL ES 3 device draws. */
    const val MAX_SIZE = 4096
  }
}
