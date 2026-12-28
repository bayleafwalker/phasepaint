// Abstract kernel contract for engine/src/grain.blood and engine/grain.rs.
// A key's high 28 bits choose an immutable bank of sixteen RGBA words.
// Its low nibble selects the starting phase within that bank.
function Index(key: bv32, step: bv32): bv32 {
  (key & 0xfffffff0) + ((key + step) & 15)
}

lemma {:isolate_assertions} Rotation(key: bv32, step: bv32)
  ensures Index(key, 0) == key
  ensures Index(key, step + 16) == Index(key, step)
  ensures Index(key, step) == ((key & 0xfffffff0) | ((key + step) & 15))
  ensures Bank(Index(key, step)) == Bank(key)
  ensures (Index(key, step) & 15) == (((key & 15) + (step & 15)) & 15)
  ensures Index(key, step) <= (key | 15)
  ensures key <= 0xfffffff0 && step <= 15 ==> (key as bv33) + (step as bv33) < 0x100000000
{}

function Bank(key: bv32): bv32 { key >> 4 }

ghost predicate Valid(size: nat, offsets: seq<nat>, keys: seq<bv32>, count: nat) {
  |offsets| == |keys| &&
  count <= 0xfffffff0 &&
  (forall i :: 0 <= i < |keys| ==>
    offsets[i] < size && keys[i] <= 0xfffffff0) &&
  (forall i, j: bv32 :: 0 <= i < |keys| && Bank(j) == Bank(keys[i]) ==> (j as int) < count) &&
  (forall i, j :: 0 <= i < j < |keys| ==> offsets[i] != offsets[j])
}

function {:isolate_assertions} Read(keys: seq<bv32>, ramp: seq<bv32>, i: nat, step: bv32): bv32
  requires i < |keys|
  requires forall j: bv32 :: Bank(j) == Bank(keys[i]) ==> (j as int) < |ramp|
{
  Rotation(keys[i], step);
  assert Bank(Index(keys[i], step)) == Bank(keys[i]);
  assert (Index(keys[i], step) as int) < |ramp|;
  ramp[Index(keys[i], step) as int]
}

method Cycle(pixels: array<bv32>, offsets: seq<nat>, keys: seq<bv32>,
             ramp: seq<bv32>, step: bv32)
  requires Valid(pixels.Length, offsets, keys, |ramp|)
  requires step < 16
  modifies pixels
  ensures forall i :: 0 <= i < |keys| ==>
    pixels[offsets[i]] == Read(keys, ramp, i, step)
  ensures forall j :: 0 <= j < pixels.Length && j !in offsets ==>
    pixels[j] == old(pixels[j])
{
  var n := 0;
  while n < |keys|
    invariant 0 <= n <= |keys|
    invariant forall i :: 0 <= i < n ==>
      pixels[offsets[i]] == Read(keys, ramp, i, step)
    invariant forall j :: 0 <= j < pixels.Length && j !in offsets ==>
      pixels[j] == old(pixels[j])
    decreases |keys| - n
  {
    var k := keys[n];
    Rotation(k, step);
    assert Bank(Index(k, step)) == Bank(keys[n]);
    assert (k as bv33) + (step as bv33) < 0x100000000;
    assert forall i :: 0 <= i < n ==> offsets[i] != offsets[n];
    assert offsets[n] in offsets;
    pixels[offsets[n]] := ramp[Index(k, step) as int];
    n := n + 1;
  }
}

// Runtime check: accept a key below the length of a complete array of banks.
// This suffices for every index in its bank, independent of Rotation.
lemma CompleteBank(key: bv32, index: bv32, count: bv32)
  requires count <= 4096 && (count & 15) == 0
  requires key < count && Bank(index) == Bank(key)
  ensures index < count
  ensures key <= 0xfffffff0
{}

// The runtime's adjacent test implies pairwise distinct offsets.
lemma Increasing(offsets: seq<nat>, i: nat, j: nat)
  requires i < j < |offsets|
  requires forall k :: 0 < k < |offsets| ==> offsets[k-1] < offsets[k]
  ensures offsets[i] < offsets[j]
  decreases j
{
  if i + 1 < j {
    Increasing(offsets, i, j-1);
  }
}
