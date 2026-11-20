/** Standard form, record and navigation actions. Specialized widgets keep their native controls. */
export default function Button({ variant = 'secondary', compact = false, className = '', ...props }) {
  return <button type="button" {...props} className={`action ${className}`.trimEnd()}
    data-variant={variant} data-compact={compact || undefined} />;
}
