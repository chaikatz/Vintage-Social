import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors, spacing, type } from "@/theme";
import type { Growth } from "@/api/growth";
import { growthFootnote, growthSections, type GrowthRow } from "@/utils/growthWords";

/**
 * How the club is growing, as the admins' Growth screen draws it: each
 * section a title, its numbers in plain type, and its lines of words
 * (src/utils/growthWords.ts). No chart: the numbers are small, and a count
 * the database withheld reads "fewer than 5", which a chart could not draw.
 */
export function GrowthSections({ growth }: { growth: Growth }) {
  return (
    <View>
      {growthSections(growth).map((section) => (
        <View key={section.title} style={styles.section}>
          <Text style={styles.title} accessibilityRole="header">
            {section.title}
          </Text>
          {section.lead ? <Text style={styles.lead}>{section.lead}</Text> : null}
          {section.head ? (
            <View style={styles.row}>
              <Text style={styles.label} />
              {section.head.map((h) => (
                <Text key={h} style={[styles.value, styles.column, styles.headText]}>
                  {h}
                </Text>
              ))}
            </View>
          ) : null}
          {section.rows.map((r) => (
            <Row key={r.label} row={r} columns={section.head != null} />
          ))}
          {section.lines?.map((line) => (
            <Text key={line} style={styles.line}>
              {line}
            </Text>
          ))}
          {section.list ? (
            <>
              <Text style={styles.listTitle}>{section.list.title}</Text>
              {section.list.rows.length ? (
                section.list.rows.map((r) => <Row key={r.label} row={r} columns={false} />)
              ) : (
                <Text style={styles.line}>{section.list.empty}</Text>
              )}
            </>
          ) : null}
        </View>
      ))}
      <Text style={styles.footnote}>{growthFootnote(growth)}</Text>
    </View>
  );
}

function Row({ row, columns }: { row: GrowthRow; columns: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{row.label}</Text>
      {row.values.map((v, i) => (
        <Text key={i} style={[styles.value, columns && styles.column]}>
          {v}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  title: { ...type.label, marginBottom: spacing.sm },
  lead: { ...type.body, fontWeight: "600", marginBottom: spacing.xs },
  row: { flexDirection: "row", alignItems: "baseline", paddingVertical: 3, gap: spacing.sm },
  label: { ...type.body, flex: 1, color: colors.inkSoft },
  value: { ...type.body, fontVariant: ["tabular-nums"], textAlign: "right" },
  column: { width: 64 },
  headText: { ...type.caption, color: colors.inkFaint },
  line: { ...type.body, marginTop: spacing.xs },
  listTitle: { ...type.caption, marginTop: spacing.md, marginBottom: spacing.xs },
  footnote: { ...type.caption, marginTop: spacing.lg, marginBottom: spacing.xl },
});
