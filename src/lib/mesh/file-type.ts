export const MESH_EXTENSIONS = [".obj", ".stl", ".glb", ".fbx", ".ply"];
/** For a file input's `accept`. */
export const MESH_ACCEPT = MESH_EXTENSIONS.join(",");

/** Browsers give these files no MIME type, or an inconsistent one, so the pool
 * keys them on this instead. */
export const MESH_TYPE = "model/x-openmosh-mesh";

export function meshExtension(name: string): string {
	return name.slice(name.lastIndexOf(".")).toLowerCase();
}

export function isMeshFile(file: File): boolean {
	return (
		file.type === MESH_TYPE ||
		MESH_EXTENSIONS.includes(meshExtension(file.name))
	);
}

/** The same file under MESH_TYPE; name and timestamp are kept, so its id is too. */
export function asMeshFile(file: File): File {
	if (file.type === MESH_TYPE) return file;
	return new File([file], file.name, {
		type: MESH_TYPE,
		lastModified: file.lastModified,
	});
}
