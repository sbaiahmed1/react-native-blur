package com.sbaiahmed1.reactnativeblur

import java.lang.reflect.Method

/** Calls one method by reflection, looked up once with [find] on its first target. Any failure lasts and is reported once. */
internal class MethodReader(private val onFailure: (Throwable) -> Unit, private val find: (Any) -> Method) {
  private var method: Method? = null

  var failed = false
    private set

  /** What the method returns, or null once it has failed. */
  fun call(target: Any, vararg arguments: Any): Any? {
    if (failed) return null
    return try {
      val found = method ?: find(target).also { method = it }
      found.invoke(target, *arguments)
    } catch (e: Exception) {
      failed = true
      onFailure(e)
      null
    }
  }
}
