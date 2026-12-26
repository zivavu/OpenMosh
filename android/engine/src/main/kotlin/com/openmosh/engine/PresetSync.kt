package com.openmosh.engine

/** What makes this phone and the account hold the same presets. */
data class SyncPlan(
	/** The presets as both sides should end up. */
	val merged: List<Preset>,
	val create: List<Preset>,
	val update: List<Preset>,
	val delete: List<String>,
) {
	val changesAccount get() = create.isNotEmpty() || update.isNotEmpty() || delete.isNotEmpty()
}

/**
 * Compares both sides with [plan]'s `base`, what they held when they last agreed, so a preset missing
 * from one is told apart from one that is new on the other. Where both changed, an edit beats a
 * removal and this phone's edit wins. Who can see a preset is only ever taken from the account.
 */
object PresetSync {
	fun plan(local: List<Preset>, remote: List<Preset>, base: List<Preset>): SyncPlan {
		val remoteById = remote.associateBy { it.id }
		val baseById = base.associateBy { it.id }
		val create = mutableListOf<Preset>()
		val update = mutableListOf<Preset>()
		val delete = mutableListOf<String>()

		val kept = local.mapNotNull { mine ->
			val theirs = remoteById[mine.id]
			val untouched = mine.sameWork(baseById[mine.id])
			when {
				theirs == null && untouched -> null
				theirs == null -> mine.copy(isPublic = false).also(create::add)
				untouched || mine.sameWork(theirs) -> theirs
				else -> mine.copy(isPublic = theirs.isPublic).also(update::add)
			}
		}

		val localIds = local.mapTo(HashSet()) { it.id }
		val arrived = remote.filter { theirs ->
			if (theirs.id in localIds) return@filter false
			val removedHere = theirs.sameWork(baseById[theirs.id])
			if (removedHere) delete += theirs.id
			!removedHere
		}
		return SyncPlan(kept + arrived, create, update, delete)
	}

	private fun Preset.sameWork(other: Preset?) = other != null && copy(isPublic = other.isPublic) == other
}
