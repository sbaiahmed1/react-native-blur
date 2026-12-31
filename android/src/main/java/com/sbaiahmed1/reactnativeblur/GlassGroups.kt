package com.sbaiahmed1.reactnativeblur

import android.graphics.Matrix
import android.view.View
import android.view.ViewGroup

/** One glass host that can share a pass: its place in the root and, per level from the root down, the views painted behind it. */
internal class GlassMember(val host: BackdropHostView, val blurRadius: Float, val left: Int, val top: Int, val path: List<View>, val behind: List<List<View>>)

/** Hosts that share one capture, and how many views from the root down are above all of them. */
internal class GlassGroup(val members: List<GlassMember>, val shared: Int)

/** Splits glass hosts into groups that can be captured together without walking their own surroundings too often. */
internal object GlassGroups {
  // Views behind one host only, below the views the group shares. Every host of the group walks all of them.
  private const val MAX_OWN_VIEWS = 16

  // How many times larger than its hosts together a shared capture may be.
  private const val MAX_SPREAD = 2L

  /** Whether hosts of [hostArea] px together may share a capture of [width] by [height] px. */
  fun isDense(width: Int, height: Int, hostArea: Long): Boolean = width.toLong() * height <= hostArea * MAX_SPREAD

  fun split(members: List<GlassMember>, out: ArrayList<GlassGroup>) {
    if (members.isEmpty()) return
    val shared = sharedLength(members.map { it.path })
    if (members.size == 1 || members.all { ownViews(it, shared) <= MAX_OWN_VIEWS }) {
      out.add(GlassGroup(members, shared))
      return
    }
    // The first views the hosts do not have in common split them into smaller groups, which share more.
    for (part in members.groupBy { it.path[shared] }.values) split(part, out)
  }

  /** Whether [member] can share a capture with [others], whose last node px may reach over the edge of a neighbour that shows something else. */
  fun canJoin(member: GlassMember, others: List<GlassMember>, shared: Int, scale: Int): Boolean =
    others.none { reachesInto(member, it, scale) && (showsOwn(member, shared) || showsOwn(it, shared)) }

  private fun reachesInto(a: GlassMember, b: GlassMember, scale: Int): Boolean =
    overlaps(a.left, a.host.width, b.left, b.host.width, scale) && overlaps(a.top, a.host.height, b.top, b.host.height, scale)

  /** Whether two hosts overlap along one axis when each is captured in whole px of [scale] view px. */
  fun overlaps(start: Int, size: Int, otherStart: Int, otherSize: Int, scale: Int): Boolean =
    start < otherStart + BackdropReduction.nodeSize(otherSize, scale) * scale && otherStart < start + BackdropReduction.nodeSize(size, scale) * scale

  // Whether anything is behind the host that the group does not draw for all of its members.
  private fun showsOwn(member: GlassMember, shared: Int): Boolean =
    showsOwn(member.behind, shared) { member.path[it].background != null }

  /** The same for the views [behind] per level, where [hasBackground] tells whether the parent at a level has one. */
  inline fun showsOwn(behind: List<List<Any>>, shared: Int, hasBackground: (Int) -> Boolean): Boolean {
    for (level in shared - 1 until behind.size) {
      if (behind[level].isNotEmpty() || (level >= shared && hasBackground(level))) return true
    }
    return false
  }

  /** How many entries from the start every path has in common, leaving each path at least its own last entry. */
  fun sharedLength(paths: List<List<Any>>): Int {
    val first = paths[0]
    var length = first.size - 1
    for (path in paths) {
      length = minOf(length, path.size - 1)
      var index = 0
      while (index < length && path[index] === first[index]) index++
      length = index
    }
    return length
  }

  private fun ownViews(member: GlassMember, shared: Int): Int {
    var count = 0
    for (level in shared - 1 until member.behind.size) {
      for (view in member.behind[level]) {
        count += countViews(view, MAX_OWN_VIEWS + 1 - count)
        if (count > MAX_OWN_VIEWS) return count
      }
    }
    return count
  }

  private fun countViews(view: View, limit: Int): Int {
    var count = 1
    val group = view as? ViewGroup ?: return count
    for (index in 0 until group.childCount) {
      if (count >= limit) return count
      count += countViews(group.getChildAt(index), limit - count)
    }
    return count
  }

  /** The whole px [matrix] moves by, packed as x and y in [out], or false when it does anything else. */
  fun wholeOffset(matrix: Matrix, values: FloatArray, out: IntArray): Boolean {
    matrix.getValues(values)
    return wholeOffset(values, out)
  }

  fun wholeOffset(values: FloatArray, out: IntArray): Boolean {
    if (values[0] != 1f || values[4] != 1f || values[1] != 0f || values[3] != 0f) return false
    if (values[6] != 0f || values[7] != 0f || values[8] != 1f) return false
    val x = Math.round(values[2])
    val y = Math.round(values[5])
    // Written so that NaN is not an offset either.
    if (!(Math.abs(values[2] - x) <= OFFSET_SLOP && Math.abs(values[5] - y) <= OFFSET_SLOP)) return false
    out[0] = x
    out[1] = y
    return true
  }

  private const val OFFSET_SLOP = 0.001f
}
