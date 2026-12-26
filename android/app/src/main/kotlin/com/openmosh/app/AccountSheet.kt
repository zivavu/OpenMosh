package com.openmosh.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.maxLength
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.openmosh.engine.Nickname
import com.openmosh.engine.Preset

/** What the account sheet was opened for. */
sealed interface AccountErrand {
	data object Visit : AccountErrand

	/** Changing who sees a preset takes a sign-in and a nickname. */
	data class Publish(val preset: Preset, val public: Boolean) : AccountErrand

	/** A report takes a sign-in. */
	data object Report : AccountErrand
}

class AccountActions(
	val onSignIn: () -> Unit,
	val onNickname: (String, onDone: () -> Unit) -> Unit,
	val onSignOut: () -> Unit,
	val onUnblock: (owner: String) -> Unit,
	val onDelete: () -> Unit,
)

@Composable
fun AccountSheet(
	errand: AccountErrand,
	account: Account?,
	busy: Boolean,
	trouble: String?,
	backedUp: Boolean,
	blocked: Map<String, String>,
	actions: AccountActions,
	onDismiss: () -> Unit,
) {
	var naming by remember { mutableStateOf(false) }
	when {
		account == null -> MoshSheet("Account", onDismiss) { SignIn(errand, busy, trouble, actions.onSignIn) }
		naming || account.nickname == null && errand is AccountErrand.Publish ->
			MoshSheet(if (account.nickname == null) "Pick a nickname" else "Change nickname", onDismiss) {
				NicknameStep(account.nickname, busy, trouble) { actions.onNickname(it) { naming = false } }
			}
		else -> MoshSheet(account.nickname ?: "Account", onDismiss) {
			Profile(account, busy, trouble, backedUp, blocked, actions) { naming = true }
		}
	}
}

@Composable
private fun ColumnScope.SignIn(errand: AccountErrand, busy: Boolean, trouble: String?, onSignIn: () -> Unit) {
	Note(
		when (errand) {
			AccountErrand.Visit -> "Sign in to back up your presets and share them. Everything else works without an account."
			is AccountErrand.Publish ->
				if (errand.public) {
					"Sign in to make \"${errand.preset.name}\" public. Your other presets get backed up, and only you can see those."
				} else {
					"Sign in to make \"${errand.preset.name}\" private."
				}
			AccountErrand.Report -> "Sign in to send the report."
		},
	)
	Trouble(trouble)
	WideCommit(if (busy) "Signing in…" else "Sign in with Google", enabled = !busy, onClick = onSignIn)
}

@Composable
private fun ColumnScope.NicknameStep(current: String?, busy: Boolean, trouble: String?, onPick: (String) -> Unit) {
	val name = rememberTextFieldState(current.orEmpty(), TextRange(0, current.orEmpty().length))
	val focus = remember { FocusRequester() }
	val typed = name.text.toString()
	val ready = !busy && Nickname.isValid(typed) && typed != current
	LaunchedEffect(Unit) { focus.requestFocus() }
	Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.imePadding()) {
		BasicTextField(
			state = name,
			inputTransformation = InputTransformation.maxLength(Nickname.MAX_LENGTH),
			lineLimits = TextFieldLineLimits.SingleLine,
			textStyle = OpenMoshType.EffectName.copy(color = Color.White),
			cursorBrush = SolidColor(OpenMoshColors.Live),
			keyboardOptions = KeyboardOptions(
				capitalization = KeyboardCapitalization.None,
				autoCorrectEnabled = false,
				keyboardType = KeyboardType.Ascii,
				imeAction = ImeAction.Done,
			),
			onKeyboardAction = { if (ready) onPick(typed) },
			modifier = Modifier
				.fillMaxWidth()
				.background(OpenMoshColors.Control, RowShape)
				.padding(horizontal = 18.dp, vertical = 20.dp)
				.focusRequester(focus)
				.semantics { contentDescription = "Nickname" },
		)
		Note("People see it on your public presets. Use 3 to ${Nickname.MAX_LENGTH} letters, numbers or underscores.")
		if (current == null) {
			Note(
				"Keep nicknames and preset names free of hate, harassment, sexual content and spam, and don't share " +
					"looks with dangerous flashing. Presets that break this get taken down, and the account can be closed.",
			)
		}
		Trouble(trouble)
		WideCommit(
			label = when {
				busy -> "Checking…"
				current == null -> "Agree and continue"
				else -> "Change nickname"
			},
			enabled = ready,
			onClick = { onPick(typed) },
		)
	}
}

@Composable
private fun ColumnScope.Profile(
	account: Account,
	busy: Boolean,
	trouble: String?,
	backedUp: Boolean,
	blocked: Map<String, String>,
	actions: AccountActions,
	onName: () -> Unit,
) {
	var deleting by remember { mutableStateOf(false) }
	Note(if (backedUp) "Your presets are backed up." else "Your presets get backed up when you're online.")
	Trouble(trouble)
	ActionRow(MoshIcons.Pencil, if (account.nickname == null) "Pick a nickname" else "Change nickname", onName, enabled = !busy)
	for ((owner, nickname) in blocked) {
		ActionRow(MoshIcons.EyeOff, "Unblock $nickname", { actions.onUnblock(owner) }, note = "You don't see their presets")
	}
	ActionRow(
		MoshIcons.ExternalLink,
		"Sign out",
		actions.onSignOut,
		note = "Your presets stay on this phone. Public ones stay public",
		enabled = !busy,
	)
	ActionRow(MoshIcons.Trash, "Delete account", { deleting = true }, enabled = !busy, busy = busy)
	if (deleting) {
		DiscardDialog(
			title = "Delete your account?",
			message = "This deletes your nickname, your backup and your public presets, and can't be undone. " +
				"The presets on this phone stay. Google asks you to sign in once more first.",
			keep = "Keep it",
			discard = "Delete",
			onKeep = { deleting = false },
			onDiscard = {
				deleting = false
				actions.onDelete()
			},
		)
	}
}

/** Words on a sheet. */
@Composable
fun Note(text: String) = Text(
	text = text,
	style = OpenMoshType.Label,
	color = OpenMoshColors.TextSecondary,
	modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 4.dp, bottom = 10.dp),
)

/** Why the last try failed. */
@Composable
fun Trouble(text: String?) {
	if (text == null) return
	Text(
		text = text,
		style = OpenMoshType.Label,
		color = OpenMoshColors.Rec,
		modifier = Modifier.padding(start = 12.dp, end = 12.dp, bottom = 10.dp),
	)
}

@Composable
private fun WideCommit(label: String, enabled: Boolean, onClick: () -> Unit) =
	CommitPill(label, onClick, Modifier.fillMaxWidth(), enabled = enabled)
