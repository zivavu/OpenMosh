package com.openmosh.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.openmosh.engine.EffectPack

class MainActivity : ComponentActivity() {
	private var view: MoshView? = null

	override fun onCreate(savedInstanceState: Bundle?) {
		super.onCreate(savedInstanceState)
		enableEdgeToEdge()
		val pack = EffectPack.parse(assets.open("effects.json").bufferedReader().use { it.readText() })
		setContent {
			var names by remember { mutableStateOf("") }
			val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
				if (uri != null) TestCard.load(contentResolver, uri)?.let { view?.setSource(it) }
			}
			Box(
				Modifier
					.fillMaxSize()
					.background(Color.Black),
			) {
				AndroidView(
					modifier = Modifier.fillMaxSize(),
					factory = { ctx ->
						MoshView(ctx, pack) { links -> names = links.joinToString("  ·  ") { it.effect.name } }
							.also { view = it }
					},
				)
				Box(Modifier.fillMaxSize().pointerInput(Unit) { detectTapGestures { view?.roll() } })
				Text(
					names,
					color = Color.White,
					modifier = Modifier
						.align(Alignment.TopCenter)
						.safeDrawingPadding()
						.padding(16.dp),
				)
				Button(
					onClick = {
						pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
					},
					modifier = Modifier
						.align(Alignment.BottomCenter)
						.safeDrawingPadding()
						.padding(24.dp),
				) { Text("Pick a photo") }
			}
		}
	}

	override fun onResume() {
		super.onResume()
		view?.onResume()
	}

	override fun onPause() {
		view?.onPause()
		super.onPause()
	}
}
