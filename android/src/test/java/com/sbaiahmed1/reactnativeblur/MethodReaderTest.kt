package com.sbaiahmed1.reactnativeblur

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MethodReaderTest {
  @Test fun callsTheMethodAndLooksItUpOnce() {
    var lookups = 0
    val length = MethodReader({}) {
      lookups++
      String::class.java.getMethod("length")
    }
    assertEquals(3, length.call("abc"))
    assertEquals(5, length.call("abcde"))
    assertEquals(1, lookups)
    assertFalse(length.failed)
  }

  @Test fun aMissingMethodFailsForGood() {
    var lookups = 0
    var failures = 0
    val missing = MethodReader({ failures++ }) {
      lookups++
      String::class.java.getMethod("missing")
    }
    assertNull(missing.call("abc"))
    assertNull(missing.call("abc"))
    assertEquals(1, lookups)
    assertEquals(1, failures)
    assertTrue(missing.failed)
  }
}
